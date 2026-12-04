import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUZZLE_BANK } from '../../server/puzzles.mjs';

const TEST_PORT = 18789;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const puzzleAnswerMap = new Map<string, string>();
for (const p of PUZZLE_BANK) {
  puzzleAnswerMap.set(p.puzzle_content, p.correct_answer);
}

async function waitForServer(url: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Local coordinator did not start in time.');
}

async function api(pathName: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers || {});
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${BASE_URL}${pathName}`, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

describe('Security, Atomic Concurrency, and SQL Migration Verification', () => {
  let serverProc: ChildProcess | null = null;
  let adminToken = '';

  beforeAll(async () => {
    serverProc = spawn('node', ['server/local-coordinator.mjs', '--port', String(TEST_PORT)], {
      cwd: process.cwd(),
      stdio: 'ignore',
    });
    await waitForServer(BASE_URL);

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        password: 'Paelc@sakho2026',
      }),
    });
    expect(login.ok).toBe(true);
    adminToken = login.body.token;
  });

  afterAll(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
  });

  it('enforces strict RLS, session hashing, and atomic locking in Supabase SQL migrations', () => {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/001_schema.sql'),
      'utf8',
    );
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/002_rls_and_rpcs.sql'),
      'utf8',
    );
    const seedSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/003_seed_puzzles.sql'),
      'utf8',
    );

    expect(schemaSql).toContain('idx_rounds_one_open_per_room');
    expect(schemaSql).toContain('buzz_attempt_id uuid unique');
    expect(rlsSql).toContain('alter table public.puzzles enable row level security');
    expect(rlsSql).toContain('alter table public.participants enable row level security');
    expect(rlsSql).toContain('create policy "puzzles_admin_all"');
    expect(rlsSql).toContain('for update');
    expect(rlsSql).toContain('on conflict (buzz_attempt_id) do nothing');
    expect(rlsSql).toContain('hash_session_secret');
    expect(seedSql).toContain("'P120'");
  });

  it('blocks unauthenticated/participant access to admin endpoints, private room data, and puzzle keys', async () => {
    // 37. Participant cannot create rooms
    const createRes = await api('/api/admin/rooms', {
      method: 'POST',
      body: JSON.stringify({ name: 'Rogue Room', room_code: 'ROGUE1' }),
    });
    expect(createRes.status).toBe(401);

    // 40. Public puzzle catalog must NEVER include correct_answer or accepted_answers
    const pubPuzzles = await api('/api/public/puzzles');
    expect(pubPuzzles.status).toBe(200);
    expect(pubPuzzles.body.length).toBeGreaterThanOrEqual(100);
    for (const pz of pubPuzzles.body) {
      expect(pz).not.toHaveProperty('correct_answer');
      expect(pz).not.toHaveProperty('accepted_answers');
      expect(pz).not.toHaveProperty('explanation');
    }

    // Create two rooms as admin to test cross-room isolation
    const r1 = await api(
      '/api/admin/rooms',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Room One',
          room_code: 'SEC001',
          puzzle_timer_seconds: 20,
          english_points: 5,
          status: 'open',
        }),
      },
      adminToken,
    );
    expect(r1.status).toBe(201);

    const r2 = await api(
      '/api/admin/rooms',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Room Two',
          room_code: 'SEC002',
          puzzle_timer_seconds: 20,
          english_points: 5,
          status: 'open',
        }),
      },
      adminToken,
    );
    expect(r2.status).toBe(201);

    const secretA = 'participant-a-secret-token-123456';
    const joinA = await api('/api/participant/join', {
      method: 'POST',
      body: JSON.stringify({
        roomCode: 'SEC001',
        name: 'Alice',
        teamName: 'Team A',
        sessionSecret: secretA,
      }),
    });
    expect(joinA.status).toBe(200);

    // 42. Participant from SEC001 cannot access SEC002 state or host snapshots
    const crossRoom = await api('/api/participant/state', {
      method: 'POST',
      body: JSON.stringify({
        roomCode: 'SEC002',
        participantId: joinA.body.participant.id,
        sessionSecret: secretA,
      }),
    });
    expect(crossRoom.status).toBe(401);

    const hostLeak = await api(`/api/host/rooms/code/SEC002`);
    expect(hostLeak.status).toBe(401);

    // 38 & 39. Wrong session secret cannot buzz or submit on another participant's behalf
    const spoofBuzz = await api('/api/participant/buzz', {
      method: 'POST',
      body: JSON.stringify({
        participantId: joinA.body.participant.id,
        sessionSecret: 'wrong-secret-token-0000000',
      }),
    });
    expect(spoofBuzz.status).toBe(401);

    // Clean up
    await api(`/api/admin/rooms/${r1.body.id}`, { method: 'DELETE' }, adminToken);
    await api(`/api/admin/rooms/${r2.body.id}`, { method: 'DELETE' }, adminToken);
  });

  it('handles 10 concurrent submissions atomically with unique contiguous queue order and single point awards', async () => {
    const roomRes = await api(
      '/api/admin/rooms',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Concurrency Stress Room',
          room_code: 'RACE10',
          puzzle_timer_seconds: 20,
          english_points: 5,
          status: 'open',
        }),
      },
      adminToken,
    );
    expect(roomRes.status).toBe(201);
    const roomId = roomRes.body.id;

    await api(`/api/host/rooms/${roomId}/open-buzzer`, { method: 'POST' }, adminToken);

    // Join 10 participants concurrently
    const players = Array.from({ length: 10 }, (_, idx) => ({
      name: `Player ${idx + 1}`,
      teamName: `Team ${idx + 1}`,
      secret: `secret-concurrent-player-${idx + 1}-abcdefghij`,
    }));

    const joined = await Promise.all(
      players.map((pl) =>
        api('/api/participant/join', {
          method: 'POST',
          body: JSON.stringify({
            roomCode: 'RACE10',
            name: pl.name,
            teamName: pl.teamName,
            sessionSecret: pl.secret,
          }),
        }),
      ),
    );
    const participantIds = joined.map((j) => j.body.participant.id as string);

    // Double-click buzz concurrently per player — must yield identical attempt ID
    const buzzResponses = await Promise.all(
      participantIds.map(async (pid, idx) => {
        const [b1, b2] = await Promise.all([
          api('/api/participant/buzz', {
            method: 'POST',
            body: JSON.stringify({ participantId: pid, sessionSecret: players[idx].secret }),
          }),
          api('/api/participant/buzz', {
            method: 'POST',
            body: JSON.stringify({ participantId: pid, sessionSecret: players[idx].secret }),
          }),
        ]);
        expect(b1.body.attempt.id).toBe(b2.body.attempt.id);
        return b1.body.attempt;
      }),
    );

    // All 10 receive distinct puzzles in the same round
    const puzzleIds = new Set(buzzResponses.map((a) => a.puzzle.id));
    expect(puzzleIds.size).toBe(10);

    // Submit all 10 answers concurrently AND attempt duplicate replay submissions
    const submitResults = await Promise.all(
      buzzResponses.map(async (attempt, idx) => {
        const answer = puzzleAnswerMap.get(attempt.puzzle.puzzle_content)!;
        expect(answer).toBeTruthy();

        const [s1, s2] = await Promise.all([
          api('/api/participant/submit', {
            method: 'POST',
            body: JSON.stringify({
              attemptId: attempt.id,
              participantId: participantIds[idx],
              sessionSecret: players[idx].secret,
              answer,
            }),
          }),
          api('/api/participant/submit', {
            method: 'POST',
            body: JSON.stringify({
              attemptId: attempt.id,
              participantId: participantIds[idx],
              sessionSecret: players[idx].secret,
              answer,
            }),
          }),
        ]);

        // Exactly one awards 5 points, the replay awards 0 points
        expect(s1.body.points_awarded + s2.body.points_awarded).toBe(5);
        return s1.body.already_submitted ? s2.body : s1.body;
      }),
    );

    const positions = submitResults.map((r) => r.queue_position as number).sort((a, b) => a - b);
    expect(positions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    // Host snapshot verifies exact queue order and stats
    const snap = await api(`/api/host/rooms/id/${roomId}`, { method: 'GET' }, adminToken);
    expect(snap.body.active_queue.length).toBe(10);
    expect(snap.body.active_queue[0].status).toBe('active');
    expect(snap.body.stats.correct_challenges).toBe(10);
    expect(snap.body.score_events.length).toBe(10);

    // 30. Reset round clears active queue without deleting score/attempt history
    await api(`/api/host/rooms/${roomId}/reset-round`, { method: 'POST' }, adminToken);
    const afterReset = await api(`/api/host/rooms/id/${roomId}`, { method: 'GET' }, adminToken);
    expect(afterReset.body.active_queue.length).toBe(0);
    expect(afterReset.body.score_events.length).toBe(10);

    // Host cannot advance to next round while a round is open
    await api(`/api/host/rooms/${roomId}/open-buzzer`, { method: 'POST' }, adminToken);
    const badNext = await api(`/api/host/rooms/${roomId}/next-round`, { method: 'POST' }, adminToken);
    expect(badNext.status).toBe(409);

    await api(`/api/admin/rooms/${roomId}`, { method: 'DELETE' }, adminToken);
  });

  it('rejects submissions after server-side deadline expiration and never awards points', async () => {
    const roomRes = await api(
      '/api/admin/rooms',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Expiry Test Room',
          room_code: 'EXP001',
          puzzle_timer_seconds: 1,
          english_points: 5,
          status: 'open',
        }),
      },
      adminToken,
    );
    expect(roomRes.status).toBe(201);
    const roomId = roomRes.body.id;
    await api(`/api/host/rooms/${roomId}/open-buzzer`, { method: 'POST' }, adminToken);

    const secret = 'secret-expiry-test-token-123456';
    const joined = await api('/api/participant/join', {
      method: 'POST',
      body: JSON.stringify({
        roomCode: 'EXP001',
        name: 'Late Solver',
        teamName: 'Team Late',
        sessionSecret: secret,
      }),
    });
    const pid = joined.body.participant.id;

    const buzz = await api('/api/participant/buzz', {
      method: 'POST',
      body: JSON.stringify({ participantId: pid, sessionSecret: secret }),
    });
    expect(buzz.status).toBe(200);
    const answer = puzzleAnswerMap.get(buzz.body.attempt.puzzle.puzzle_content)!;

    // Wait past the 1s server deadline
    await new Promise((r) => setTimeout(r, 1150));

    const lateSubmit = await api('/api/participant/submit', {
      method: 'POST',
      body: JSON.stringify({
        attemptId: buzz.body.attempt.id,
        participantId: pid,
        sessionSecret: secret,
        answer,
      }),
    });
    expect(lateSubmit.status).toBe(200);
    expect(lateSubmit.body.status).toBe('expired');
    expect(lateSubmit.body.is_correct).toBe(false);
    expect(lateSubmit.body.points_awarded).toBe(0);
    expect(lateSubmit.body.total_english_points).toBe(0);

    await api(`/api/admin/rooms/${roomId}`, { method: 'DELETE' }, adminToken);
  });
});
