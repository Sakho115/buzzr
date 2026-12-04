import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { URL } from 'node:url';
import { PUZZLE_BANK } from './puzzles.mjs';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return fallback;
}

const PORT = Number(process.env.PORT || getArg('--port', '8787'));
const HOST = process.env.HOST || getArg('--host', '0.0.0.0');
const PERSIST_FILE = process.env.BUZZR_PERSIST_FILE || getArg('--persist', '');
const ADMIN_PASSWORD = process.env.BUZZR_ADMIN_PASSWORD || 'Paelc@sakho2026';
const TOKEN_SECRET = process.env.BUZZR_LOCAL_SECRET || crypto.randomBytes(32).toString('hex');

const puzzles = PUZZLE_BANK.map((p, index) => ({
  id: `puzzle-${String(index + 1).padStart(3, '0')}`,
  ...p,
  is_active: true,
}));
const puzzleById = new Map(puzzles.map((p) => [p.id, p]));

function normalizeAnswer(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAnswerMatch(submitted, correctAnswer, acceptedAnswers = []) {
  const norm = normalizeAnswer(submitted);
  if (!norm) return false;
  if (norm === normalizeAnswer(correctAnswer)) return true;
  return acceptedAnswers.some((alt) => normalizeAnswer(alt) === norm);
}

function hashSecret(secret) {
  return crypto.createHash('sha256').update(String(secret ?? '')).digest('hex');
}

function signAdminToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || parsed.role !== 'admin' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function createInitialState() {
  return {
    rooms: [],
    participants: [],
    rounds: [],
    buzz_attempts: [],
    eligible_queue: [],
    round_results: [],
    score_events: [],
    room_events: [],
  };
}

let state = createInitialState();

if (PERSIST_FILE && fs.existsSync(PERSIST_FILE)) {
  try {
    state = JSON.parse(fs.readFileSync(PERSIST_FILE, 'utf8'));
  } catch (err) {
    console.error('Failed to load persisted state, starting fresh:', err);
  }
}

function saveState() {
  if (!PERSIST_FILE) return;
  try {
    fs.writeFileSync(PERSIST_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

// SSE subscribers per roomId
const roomStreams = new Map();

function broadcastRoom(roomId, eventName = 'invalidate', payload = {}) {
  const subs = roomStreams.get(roomId);
  if (!subs) return;
  const data = JSON.stringify({ roomId, at: Date.now(), ...payload });
  for (const sub of subs) {
    try {
      sub.res.write(`event: ${eventName}\ndata: ${data}\n\n`);
    } catch {
      subs.delete(sub);
    }
  }
}

function getOnlineParticipantIds(roomId) {
  const subs = roomStreams.get(roomId);
  if (!subs) return [];
  const ids = new Set();
  for (const sub of subs) {
    if (sub.participantId) ids.add(sub.participantId);
  }
  return Array.from(ids);
}

class ApiError extends Error {
  constructor(status, code, message) {
    super(`${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

function requireAdmin(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const admin = verifyAdminToken(token);
  if (!admin) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Administrator privileges required.');
  }
  return admin;
}

function verifyParticipant(participantId, sessionSecret) {
  const p = state.participants.find(
    (item) => item.id === participantId && item.session_token_hash === hashSecret(sessionSecret),
  );
  if (!p) {
    throw new ApiError(401, 'UNAUTHORIZED_PARTICIPANT', 'Invalid participant session.');
  }
  return p;
}

function getLatestRound(roomId) {
  const rounds = state.rounds
    .filter((r) => r.room_id === roomId)
    .sort((a, b) => b.round_number - a.round_number);
  return rounds[0] ?? null;
}

function expireStaleAttempts(round) {
  if (!round) return;
  const now = Date.now();
  for (const att of state.buzz_attempts) {
    if (
      att.round_id === round.id &&
      att.round_cycle === round.active_cycle &&
      att.status === 'pending' &&
      now > new Date(att.deadline_at).getTime()
    ) {
      att.status = 'expired';
      att.validated_at = new Date().toISOString();
      att.is_correct = false;
    }
  }
}

function sanitizeRoomPublic(room) {
  const count = state.participants.filter((p) => p.room_id === room.id).length;
  return {
    id: room.id,
    name: room.name,
    room_code: room.room_code,
    status: room.status,
    max_participants: room.max_participants,
    puzzle_timer_seconds: room.puzzle_timer_seconds,
    english_points: room.english_points,
    is_test_room: room.is_test_room,
    participant_count: count,
  };
}

function sanitizeParticipant(p) {
  return {
    id: p.id,
    room_id: p.room_id,
    name: p.name,
    team_name: p.team_name,
    connection_status: p.connection_status,
    total_english_points: p.total_english_points,
    is_disqualified: p.is_disqualified,
    created_at: p.created_at,
    last_seen_at: p.last_seen_at,
  };
}

function sanitizeAttempt(att) {
  if (!att) return null;
  const puzzle = puzzleById.get(att.puzzle_id);
  return {
    id: att.id,
    status: att.status,
    assigned_at: att.assigned_at,
    deadline_at: att.deadline_at,
    submitted_at: att.submitted_at,
    is_correct: att.is_correct,
    queue_position: att.queue_position,
    explanation: att.status !== 'pending' ? (puzzle?.explanation ?? null) : null,
    puzzle: {
      id: puzzle.id,
      category: puzzle.category,
      difficulty: puzzle.difficulty,
      puzzle_content: puzzle.puzzle_content,
    },
  };
}

function buildHostSnapshot(room) {
  const rounds = state.rounds
    .filter((r) => r.room_id === room.id)
    .sort((a, b) => b.round_number - a.round_number);
  const currentRound = rounds[0] ?? null;
  expireStaleAttempts(currentRound);

  const onlineIds = new Set(getOnlineParticipantIds(room.id));
  const participants = state.participants
    .filter((p) => p.room_id === room.id)
    .map((p) => ({
      ...sanitizeParticipant(p),
      connection_status: onlineIds.has(p.id) ? 'online' : p.connection_status,
    }))
    .sort(
      (a, b) =>
        b.total_english_points - a.total_english_points ||
        a.created_at.localeCompare(b.created_at),
    );
  const pById = new Map(participants.map((p) => [p.id, p]));
  const roundNumById = new Map(rounds.map((r) => [r.id, r.round_number]));

  const activeQueue = currentRound
    ? state.eligible_queue
        .filter(
          (eq) =>
            eq.round_id === currentRound.id &&
            eq.round_cycle === currentRound.active_cycle &&
            (eq.status === 'active' || eq.status === 'waiting'),
        )
        .sort((a, b) => a.queue_position - b.queue_position)
        .map((eq) => {
          const p = pById.get(eq.participant_id);
          return {
            queue_position: eq.queue_position,
            participant_id: eq.participant_id,
            name: p?.name ?? 'Unknown',
            team_name: p?.team_name ?? 'Unknown',
            status: eq.status,
            created_at: eq.created_at,
          };
        })
    : [];

  const roundAttempts = currentRound
    ? state.buzz_attempts
        .filter(
          (att) =>
            att.round_id === currentRound.id && att.round_cycle === currentRound.active_cycle,
        )
        .sort((a, b) => a.assigned_at.localeCompare(b.assigned_at))
        .map((att) => {
          const p = pById.get(att.participant_id);
          return {
            id: att.id,
            participant_id: att.participant_id,
            participant_name: p?.name ?? 'Unknown',
            team_name: p?.team_name ?? 'Unknown',
            status: att.status,
            assigned_at: att.assigned_at,
            deadline_at: att.deadline_at,
            submitted_at: att.submitted_at,
            queue_position: att.queue_position,
          };
        })
    : [];

  const roundResults = state.round_results
    .filter((rr) => rr.room_id === room.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 50)
    .map((rr) => ({
      ...rr,
      participant_name: pById.get(rr.participant_id)?.name ?? 'Unknown',
      round_number: roundNumById.get(rr.round_id),
    }));

  const scoreEvents = state.score_events
    .filter((se) => se.room_id === room.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 100);

  const roomEvents = state.room_events
    .filter((re) => re.room_id === room.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 50);

  return {
    room,
    current_round: currentRound,
    rounds,
    participants,
    active_queue: activeQueue,
    round_attempts: roundAttempts,
    round_results: roundResults,
    score_events: scoreEvents,
    room_events: roomEvents,
    stats: {
      total_participants: participants.length,
      buzz_attempts: roundAttempts.length,
      correct_challenges: roundAttempts.filter((a) => a.status === 'correct').length,
      incorrect_challenges: roundAttempts.filter(
        (a) => a.status === 'incorrect' || a.status === 'expired',
      ).length,
      pending_attempts: roundAttempts.filter((a) => a.status === 'pending').length,
      eligible_participants: activeQueue.length,
    },
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request payload too large.'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ApiError(400, 'INVALID_JSON', 'Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    // ── Health ────────────────────────────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, mode: 'local-coordinator', puzzles: puzzles.length });
    }

    // ── SSE Stream ────────────────────────────────────────────────────────────
    const streamMatch = pathname.match(/^\/api\/events\/room\/([^/]+)$/);
    if (req.method === 'GET' && streamMatch) {
      const roomId = decodeURIComponent(streamMatch[1]);
      const participantId = url.searchParams.get('participantId') || null;
      const role = url.searchParams.get('role') || 'participant';

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });

      if (!roomStreams.has(roomId)) roomStreams.set(roomId, new Set());
      const sub = { res, participantId, role };
      roomStreams.get(roomId).add(sub);

      if (participantId) {
        const p = state.participants.find((item) => item.id === participantId);
        if (p) {
          p.connection_status = 'online';
          p.last_seen_at = new Date().toISOString();
        }
        broadcastRoom(roomId, 'presence', { onlineParticipantIds: getOnlineParticipantIds(roomId) });
      }

      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, roomId })}\n\n`);

      const keepalive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepalive);
        }
      }, 15_000);

      req.on('close', () => {
        clearInterval(keepalive);
        const set = roomStreams.get(roomId);
        if (set) {
          set.delete(sub);
          if (participantId && !getOnlineParticipantIds(roomId).includes(participantId)) {
            const p = state.participants.find((item) => item.id === participantId);
            if (p) p.connection_status = 'offline';
            broadcastRoom(roomId, 'presence', { onlineParticipantIds: getOnlineParticipantIds(roomId) });
          }
          if (set.size === 0) roomStreams.delete(roomId);
        }
      });
      return;
    }

    // ── Auth ──────────────────────────────────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const password = String(body.password || '');
      if (password !== ADMIN_PASSWORD) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect password.');
      }
      const user = { id: 'local-admin-1', email: 'Admin', role: 'admin' };
      const token = signAdminToken({ ...user, exp: Date.now() + 24 * 60 * 60 * 1000 });
      return sendJson(res, 200, { user, token });
    }

    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const admin = requireAdmin(req);
      return sendJson(res, 200, { user: { id: admin.id, email: admin.email, role: 'admin' } });
    }

    // ── Public & Participant endpoints ────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/public/puzzles') {
      return sendJson(
        res,
        200,
        puzzles
          .filter((p) => p.is_active)
          .map(({ id, category, difficulty, puzzle_content }) => ({
            id,
            category,
            difficulty,
            puzzle_content,
          })),
      );
    }

    const pubRoomMatch = pathname.match(/^\/api\/public\/rooms\/([^/]+)$/);
    if (req.method === 'GET' && pubRoomMatch) {
      const code = decodeURIComponent(pubRoomMatch[1]).trim().toUpperCase();
      const room = state.rooms.find((r) => r.room_code === code);
      if (!room) return sendJson(res, 200, { found: false });
      return sendJson(res, 200, { found: true, room: sanitizeRoomPublic(room) });
    }

    if (req.method === 'POST' && pathname === '/api/participant/join') {
      const body = await readJsonBody(req);
      const code = String(body.roomCode || '').trim().toUpperCase();
      const name = String(body.name || '').replace(/\s+/g, ' ').trim();
      const teamName = String(body.teamName || '').replace(/\s+/g, ' ').trim();
      const sessionSecret = String(body.sessionSecret || '').trim();

      if (code.length < 3) throw new ApiError(400, 'INVALID_ROOM_CODE', 'Enter a valid room code.');
      if (!name || name.length > 60) {
        throw new ApiError(400, 'INVALID_NAME', 'Participant name must be between 1 and 60 characters.');
      }
      if (!teamName || teamName.length > 60) {
        throw new ApiError(400, 'INVALID_TEAM', 'Team name must be between 1 and 60 characters.');
      }
      if (sessionSecret.length < 16) {
        throw new ApiError(400, 'INVALID_SESSION', 'Client session secret is invalid.');
      }

      const room = state.rooms.find((r) => r.room_code === code);
      if (!room) {
        throw new ApiError(404, 'ROOM_NOT_FOUND', `No event room matches code "${code}".`);
      }

      const tokenHash = hashSecret(sessionSecret);
      const existingByToken = state.participants.find(
        (p) => p.room_id === room.id && p.session_token_hash === tokenHash,
      );
      if (existingByToken) {
        if (room.status === 'closed') {
          throw new ApiError(403, 'ROOM_CLOSED', 'This event room has closed.');
        }
        existingByToken.connection_status = 'online';
        existingByToken.last_seen_at = new Date().toISOString();
        saveState();
        return sendJson(res, 200, {
          participant: sanitizeParticipant(existingByToken),
          room: sanitizeRoomPublic(room),
        });
      }

      if (room.status !== 'open') {
        if (room.status === 'closed') {
          throw new ApiError(403, 'ROOM_CLOSED', `Room "${code}" is closed and no longer accepting participants.`);
        }
        if (room.status === 'paused') {
          throw new ApiError(403, 'ROOM_PAUSED', `Room "${code}" is currently paused.`);
        }
        throw new ApiError(403, 'ROOM_NOT_OPEN', `Room "${code}" is not open yet.`);
      }

      const dup = state.participants.find(
        (p) =>
          p.room_id === room.id &&
          p.name.trim().toLowerCase() === name.toLowerCase() &&
          p.team_name.trim().toLowerCase() === teamName.toLowerCase(),
      );
      if (dup) {
        throw new ApiError(
          409,
          'DUPLICATE_PARTICIPANT',
          `"${name}" on team "${teamName}" is already registered in this room.`,
        );
      }

      const currentCount = state.participants.filter((p) => p.room_id === room.id).length;
      if (room.max_participants != null && currentCount >= room.max_participants) {
        throw new ApiError(403, 'ROOM_FULL', 'This room has reached its maximum participant capacity.');
      }

      const nowIso = new Date().toISOString();
      const participant = {
        id: crypto.randomUUID(),
        room_id: room.id,
        name,
        team_name: teamName,
        session_token_hash: tokenHash,
        connection_status: 'online',
        total_english_points: 0,
        is_disqualified: false,
        created_at: nowIso,
        last_seen_at: nowIso,
      };
      state.participants.push(participant);
      state.room_events.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: null,
        event_type: 'participant_joined',
        participant_id: participant.id,
        metadata: { name, team_name: teamName },
        created_at: nowIso,
      });
      saveState();
      broadcastRoom(room.id);

      return sendJson(res, 200, {
        participant: sanitizeParticipant(participant),
        room: sanitizeRoomPublic(room),
      });
    }

    if (req.method === 'POST' && pathname === '/api/participant/state') {
      const body = await readJsonBody(req);
      const code = String(body.roomCode || '').trim().toUpperCase();
      const room = state.rooms.find((r) => r.room_code === code);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');

      const p = verifyParticipant(body.participantId, body.sessionSecret);
      if (p.room_id !== room.id) {
        throw new ApiError(401, 'UNAUTHORIZED_PARTICIPANT', 'Invalid participant session for this room.');
      }

      const round = getLatestRound(room.id);
      expireStaleAttempts(round);

      const attempt = round
        ? state.buzz_attempts.find(
            (a) =>
              a.round_id === round.id &&
              a.round_cycle === round.active_cycle &&
              a.participant_id === p.id,
          )
        : null;

      const myQueue = round
        ? state.eligible_queue.find(
            (eq) =>
              eq.round_id === round.id &&
              eq.round_cycle === round.active_cycle &&
              eq.participant_id === p.id,
          )
        : null;

      const pById = new Map(
        state.participants.filter((x) => x.room_id === room.id).map((x) => [x.id, x]),
      );
      const activeQueue = round
        ? state.eligible_queue
            .filter(
              (eq) =>
                eq.round_id === round.id &&
                eq.round_cycle === round.active_cycle &&
                (eq.status === 'active' || eq.status === 'waiting'),
            )
            .sort((a, b) => a.queue_position - b.queue_position)
            .map((eq) => ({
              queue_position: eq.queue_position,
              participant_id: eq.participant_id,
              name: pById.get(eq.participant_id)?.name ?? 'Unknown',
              team_name: pById.get(eq.participant_id)?.team_name ?? 'Unknown',
              status: eq.status,
            }))
        : [];

      return sendJson(res, 200, {
        server_now: new Date().toISOString(),
        room: sanitizeRoomPublic(room),
        participant: sanitizeParticipant(p),
        round,
        attempt: sanitizeAttempt(attempt),
        my_queue: myQueue ? { queue_position: myQueue.queue_position, status: myQueue.status } : null,
        active_queue: activeQueue,
      });
    }

    if (req.method === 'POST' && pathname === '/api/participant/connection') {
      const body = await readJsonBody(req);
      const p = verifyParticipant(body.participantId, body.sessionSecret);
      if (!['online', 'reconnecting', 'offline'].includes(body.status)) {
        throw new ApiError(400, 'INVALID_STATUS', 'Invalid connection status.');
      }
      p.connection_status = body.status;
      p.last_seen_at = new Date().toISOString();
      saveState();
      broadcastRoom(p.room_id);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/participant/buzz') {
      const body = await readJsonBody(req);
      const p = verifyParticipant(body.participantId, body.sessionSecret);
      if (p.is_disqualified) {
        throw new ApiError(403, 'PARTICIPANT_DISQUALIFIED', 'You have been disqualified for this event.');
      }
      const room = state.rooms.find((r) => r.id === p.room_id);
      if (!room || room.status !== 'open') {
        throw new ApiError(409, 'ROOM_NOT_OPEN', `Room is currently ${room?.status ?? 'unavailable'}.`);
      }
      const round = getLatestRound(room.id);
      if (!round || round.status !== 'open') {
        throw new ApiError(409, 'ROUND_CLOSED', 'The buzzer is not open right now.');
      }

      expireStaleAttempts(round);

      const existing = state.buzz_attempts.find(
        (a) =>
          a.round_id === round.id &&
          a.round_cycle === round.active_cycle &&
          a.participant_id === p.id,
      );
      if (existing) {
        return sendJson(res, 200, {
          server_now: new Date().toISOString(),
          already_existed: true,
          attempt: sanitizeAttempt(existing),
        });
      }

      const usedInRound = new Set(
        state.buzz_attempts
          .filter((a) => a.round_id === round.id && a.round_cycle === round.active_cycle)
          .map((a) => a.puzzle_id),
      );
      const seenByParticipant = new Set(
        state.buzz_attempts
          .filter((a) => a.room_id === room.id && a.participant_id === p.id)
          .map((a) => a.puzzle_id),
      );

      let candidates = puzzles.filter(
        (pz) => pz.is_active && !usedInRound.has(pz.id) && !seenByParticipant.has(pz.id),
      );
      if (candidates.length === 0) {
        candidates = puzzles.filter((pz) => pz.is_active && !usedInRound.has(pz.id));
      }
      if (candidates.length === 0) {
        candidates = puzzles.filter((pz) => pz.is_active);
      }

      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      const nowMs = Date.now();
      const attempt = {
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: round.id,
        round_cycle: round.active_cycle,
        participant_id: p.id,
        puzzle_id: chosen.id,
        status: 'pending',
        submitted_answer: null,
        assigned_at: new Date(nowMs).toISOString(),
        deadline_at: new Date(nowMs + room.puzzle_timer_seconds * 1000).toISOString(),
        submitted_at: null,
        validated_at: null,
        is_correct: null,
        queue_position: null,
      };
      state.buzz_attempts.push(attempt);
      state.room_events.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: round.id,
        event_type: 'buzz_requested',
        participant_id: p.id,
        metadata: { attempt_id: attempt.id, puzzle_category: chosen.category },
        created_at: attempt.assigned_at,
      });
      saveState();
      broadcastRoom(room.id);

      return sendJson(res, 200, {
        server_now: new Date(nowMs).toISOString(),
        already_existed: false,
        attempt: sanitizeAttempt(attempt),
      });
    }

    if (req.method === 'POST' && pathname === '/api/participant/submit') {
      const body = await readJsonBody(req);
      const p = verifyParticipant(body.participantId, body.sessionSecret);
      const attempt = state.buzz_attempts.find(
        (a) => a.id === body.attemptId && a.participant_id === p.id,
      );
      if (!attempt) {
        throw new ApiError(404, 'ATTEMPT_NOT_FOUND', 'Buzz attempt not found.');
      }
      const puzzle = puzzleById.get(attempt.puzzle_id);
      const room = state.rooms.find((r) => r.id === attempt.room_id);
      const round = state.rounds.find((r) => r.id === attempt.round_id);

      if (attempt.status !== 'pending') {
        return sendJson(res, 200, {
          already_submitted: true,
          status: attempt.status,
          is_correct: Boolean(attempt.is_correct),
          queue_position: attempt.queue_position,
          points_awarded: 0,
          total_english_points: p.total_english_points,
          explanation: puzzle.explanation,
          message:
            attempt.status === 'correct'
              ? 'Your correct submission was already recorded.'
              : attempt.status === 'expired'
                ? 'Time expired on this attempt.'
                : 'Your answer was already submitted.',
        });
      }

      if (!room || room.status !== 'open') {
        throw new ApiError(409, 'ROOM_NOT_OPEN', `Room is currently ${room?.status ?? 'unavailable'}.`);
      }

      const nowIso = new Date().toISOString();
      if (!round || round.status !== 'open' || round.active_cycle !== attempt.round_cycle) {
        attempt.status = 'expired';
        attempt.submitted_at = nowIso;
        attempt.validated_at = nowIso;
        attempt.is_correct = false;
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, {
          already_submitted: false,
          status: 'expired',
          is_correct: false,
          queue_position: null,
          points_awarded: 0,
          total_english_points: p.total_english_points,
          explanation: puzzle.explanation,
          message: 'The round closed before your answer was validated.',
        });
      }

      if (Date.now() > new Date(attempt.deadline_at).getTime()) {
        attempt.status = 'expired';
        attempt.submitted_at = nowIso;
        attempt.validated_at = nowIso;
        attempt.is_correct = false;
        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          event_type: 'buzz_expired',
          participant_id: p.id,
          metadata: { attempt_id: attempt.id },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, {
          already_submitted: false,
          status: 'expired',
          is_correct: false,
          queue_position: null,
          points_awarded: 0,
          total_english_points: p.total_english_points,
          explanation: puzzle.explanation,
          message: "Time's up! Your 20-second limit expired before the server received your answer.",
        });
      }

      const matched = isAnswerMatch(
        body.answer,
        puzzle.correct_answer,
        puzzle.accepted_answers,
      );

      if (!matched) {
        attempt.status = 'incorrect';
        attempt.submitted_answer = String(body.answer || '').trim().slice(0, 200);
        attempt.submitted_at = nowIso;
        attempt.validated_at = nowIso;
        attempt.is_correct = false;
        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          event_type: 'buzz_incorrect',
          participant_id: p.id,
          metadata: { attempt_id: attempt.id },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, {
          already_submitted: false,
          status: 'incorrect',
          is_correct: false,
          queue_position: null,
          points_awarded: 0,
          total_english_points: p.total_english_points,
          explanation: puzzle.explanation,
          message: 'Not quite! Wait for the next round.',
        });
      }

      const cycleEntries = state.eligible_queue.filter(
        (eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle,
      );
      const nextPos =
        cycleEntries.reduce((max, eq) => Math.max(max, eq.queue_position), 0) + 1;
      const hasActive = cycleEntries.some((eq) => eq.status === 'active');
      const queueStatus = hasActive ? 'waiting' : 'active';

      attempt.status = 'correct';
      attempt.submitted_answer = String(body.answer || '').trim().slice(0, 200);
      attempt.submitted_at = nowIso;
      attempt.validated_at = nowIso;
      attempt.is_correct = true;
      attempt.queue_position = nextPos;

      state.eligible_queue.push({
        id: crypto.randomUUID(),
        round_id: round.id,
        round_cycle: round.active_cycle,
        participant_id: p.id,
        buzz_attempt_id: attempt.id,
        queue_position: nextPos,
        status: queueStatus,
        created_at: nowIso,
      });

      if (queueStatus === 'active') {
        round.current_priority_participant_id = p.id;
      }

      let pointsAwarded = 0;
      const alreadyScored = state.score_events.some((se) => se.buzz_attempt_id === attempt.id);
      if (!alreadyScored && room.english_points > 0) {
        pointsAwarded = room.english_points;
        state.score_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          participant_id: p.id,
          round_id: round.id,
          buzz_attempt_id: attempt.id,
          points: pointsAwarded,
          reason: 'english_challenge_solved',
          created_at: nowIso,
        });
        p.total_english_points += pointsAwarded;
      }

      state.room_events.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: round.id,
        event_type: 'buzz_correct',
        participant_id: p.id,
        metadata: { attempt_id: attempt.id, queue_position: nextPos, points_awarded: pointsAwarded },
        created_at: nowIso,
      });

      saveState();
      broadcastRoom(room.id);

      return sendJson(res, 200, {
        already_submitted: false,
        status: 'correct',
        is_correct: true,
        queue_position: nextPos,
        points_awarded: pointsAwarded,
        total_english_points: p.total_english_points,
        explanation: puzzle.explanation,
        message: 'Correct! You are qualified in the answer queue.',
      });
    }

    if (req.method === 'POST' && pathname === '/api/participant/withdraw') {
      const body = await readJsonBody(req);
      const p = verifyParticipant(body.participantId, body.sessionSecret);
      const round = getLatestRound(p.room_id);
      if (round) {
        const entry = state.eligible_queue.find(
          (eq) =>
            eq.round_id === round.id &&
            eq.round_cycle === round.active_cycle &&
            eq.participant_id === p.id &&
            (eq.status === 'active' || eq.status === 'waiting'),
        );
        if (entry) {
          const wasActive = entry.status === 'active';
          entry.status = 'withdrawn';
          if (wasActive) {
            const next = state.eligible_queue
              .filter(
                (eq) =>
                  eq.round_id === round.id &&
                  eq.round_cycle === round.active_cycle &&
                  eq.status === 'waiting',
              )
              .sort((a, b) => a.queue_position - b.queue_position)[0];
            if (next) {
              next.status = 'active';
              round.current_priority_participant_id = next.participant_id;
            } else {
              round.current_priority_participant_id = null;
            }
          }
          saveState();
          broadcastRoom(p.room_id);
        }
      }
      return sendJson(res, 200, { ok: true });
    }

    // ── Admin & Host Protected Endpoints ──────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/admin/stats') {
      requireAdmin(req);
      const realRoomIds = new Set(state.rooms.filter((r) => !r.is_test_room).map((r) => r.id));
      return sendJson(res, 200, {
        total_rooms: realRoomIds.size,
        active_rooms: state.rooms.filter((r) => !r.is_test_room && r.status === 'open').length,
        total_participants: state.participants.filter((p) => realRoomIds.has(p.room_id)).length,
        total_completed_rounds: state.rounds.filter(
          (rd) => realRoomIds.has(rd.room_id) && rd.status === 'completed',
        ).length,
        total_english_points_awarded: state.score_events
          .filter((se) => realRoomIds.has(se.room_id))
          .reduce((acc, se) => acc + se.points, 0),
        test_rooms_count: state.rooms.filter((r) => r.is_test_room).length,
      });
    }

    if (req.method === 'GET' && pathname === '/api/admin/rooms') {
      requireAdmin(req);
      const sorted = [...state.rooms].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return sendJson(res, 200, sorted);
    }

    if (req.method === 'POST' && pathname === '/api/admin/rooms') {
      const admin = requireAdmin(req);
      const body = await readJsonBody(req);
      const code = String(body.room_code || '').trim().toUpperCase();
      const name = String(body.name || '').trim();
      if (name.length < 2) throw new ApiError(400, 'INVALID_NAME', 'Room name must be at least 2 characters.');
      if (!/^[A-Z0-9-]{3,16}$/.test(code)) {
        throw new ApiError(400, 'INVALID_ROOM_CODE', 'Room code must be 3–16 alphanumeric characters.');
      }
      if (state.rooms.some((r) => r.room_code === code)) {
        throw new ApiError(409, 'DUPLICATE_ROOM_CODE', `Room code "${code}" is already in use.`);
      }
      const nowIso = new Date().toISOString();
      const room = {
        id: crypto.randomUUID(),
        name,
        room_code: code,
        description: body.description ? String(body.description).trim() : null,
        status: body.status || 'open',
        max_participants: body.max_participants ? Number(body.max_participants) : null,
        puzzle_timer_seconds: Number(body.puzzle_timer_seconds || 20),
        english_points: body.english_points !== undefined ? Number(body.english_points) : 5,
        is_test_room: Boolean(body.is_test_room),
        created_by: admin.id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      state.rooms.push(room);
      state.rounds.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_number: 1,
        active_cycle: 1,
        status: 'waiting',
        opened_at: null,
        closed_at: null,
        current_priority_participant_id: null,
        created_at: nowIso,
      });
      state.room_events.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: null,
        event_type: 'room_created',
        participant_id: null,
        metadata: { room_code: room.room_code, is_test_room: room.is_test_room },
        created_at: nowIso,
      });
      saveState();
      return sendJson(res, 201, room);
    }

    const roomStatusMatch = pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/status$/);
    if (req.method === 'PATCH' && roomStatusMatch) {
      requireAdmin(req);
      const roomId = decodeURIComponent(roomStatusMatch[1]);
      const body = await readJsonBody(req);
      const room = state.rooms.find((r) => r.id === roomId);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room does not exist.');
      if (!['draft', 'open', 'paused', 'closed'].includes(body.status)) {
        throw new ApiError(400, 'INVALID_STATUS', 'Unsupported room status.');
      }
      room.status = body.status;
      room.updated_at = new Date().toISOString();
      if (body.status === 'closed') {
        for (const rd of state.rounds) {
          if (rd.room_id === room.id && rd.status === 'open') {
            rd.status = 'closed';
            rd.closed_at = room.updated_at;
          }
        }
      }
      state.room_events.push({
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: null,
        event_type: 'room_status_changed',
        participant_id: null,
        metadata: { status: body.status },
        created_at: room.updated_at,
      });
      saveState();
      broadcastRoom(room.id);
      return sendJson(res, 200, room);
    }

    const deleteRoomMatch = pathname.match(/^\/api\/admin\/rooms\/([^/]+)$/);
    if (req.method === 'DELETE' && deleteRoomMatch) {
      requireAdmin(req);
      const roomId = decodeURIComponent(deleteRoomMatch[1]);
      const idx = state.rooms.findIndex((r) => r.id === roomId);
      if (idx === -1) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room does not exist.');
      state.rooms.splice(idx, 1);
      state.participants = state.participants.filter((p) => p.room_id !== roomId);
      const roundIds = new Set(state.rounds.filter((rd) => rd.room_id === roomId).map((rd) => rd.id));
      state.rounds = state.rounds.filter((rd) => rd.room_id !== roomId);
      state.buzz_attempts = state.buzz_attempts.filter((ba) => ba.room_id !== roomId);
      state.eligible_queue = state.eligible_queue.filter((eq) => !roundIds.has(eq.round_id));
      state.round_results = state.round_results.filter((rr) => rr.room_id !== roomId);
      state.score_events = state.score_events.filter((se) => se.room_id !== roomId);
      state.room_events = state.room_events.filter((re) => re.room_id !== roomId);
      saveState();
      broadcastRoom(roomId);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/admin/test-mode/reset') {
      const admin = requireAdmin(req);
      const testRoomIds = new Set(state.rooms.filter((r) => r.is_test_room).map((r) => r.id));
      state.rooms = state.rooms.filter((r) => !r.is_test_room);
      state.participants = state.participants.filter((p) => !testRoomIds.has(p.room_id));
      const roundIds = new Set(state.rounds.filter((rd) => testRoomIds.has(rd.room_id)).map((rd) => rd.id));
      state.rounds = state.rounds.filter((rd) => !testRoomIds.has(rd.room_id));
      state.buzz_attempts = state.buzz_attempts.filter((ba) => !testRoomIds.has(ba.room_id));
      state.eligible_queue = state.eligible_queue.filter((eq) => !roundIds.has(eq.round_id));
      state.round_results = state.round_results.filter((rr) => !testRoomIds.has(rr.room_id));
      state.score_events = state.score_events.filter((se) => !testRoomIds.has(se.room_id));
      state.room_events = state.room_events.filter((re) => !testRoomIds.has(re.room_id));

      const nowIso = new Date().toISOString();
      const room = {
        id: crypto.randomUUID(),
        name: 'Event-Day Rehearsal Room',
        room_code: 'TESTBUZZ',
        description: 'Isolated test-mode room for pre-event simulation and health verification.',
        status: 'open',
        max_participants: 50,
        puzzle_timer_seconds: 20,
        english_points: 5,
        is_test_room: true,
        created_by: admin.id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const round = {
        id: crypto.randomUUID(),
        room_id: room.id,
        round_number: 1,
        active_cycle: 1,
        status: 'open',
        opened_at: nowIso,
        closed_at: null,
        current_priority_participant_id: null,
        created_at: nowIso,
      };
      const p1 = {
        id: crypto.randomUUID(),
        room_id: room.id,
        name: 'Rahul (Sample)',
        team_name: 'Team Alpha',
        session_token_hash: hashSecret('test-secret-alpha-0001'),
        connection_status: 'online',
        total_english_points: 5,
        is_disqualified: false,
        created_at: nowIso,
        last_seen_at: nowIso,
      };
      const p2 = {
        id: crypto.randomUUID(),
        room_id: room.id,
        name: 'Priya (Sample)',
        team_name: 'Team Beta',
        session_token_hash: hashSecret('test-secret-beta-0002'),
        connection_status: 'online',
        total_english_points: 5,
        is_disqualified: false,
        created_at: nowIso,
        last_seen_at: nowIso,
      };
      const p3 = {
        id: crypto.randomUUID(),
        room_id: room.id,
        name: 'Arun (Sample)',
        team_name: 'Team Gamma',
        session_token_hash: hashSecret('test-secret-gamma-0003'),
        connection_status: 'online',
        total_english_points: 0,
        is_disqualified: false,
        created_at: nowIso,
        last_seen_at: nowIso,
      };
      round.current_priority_participant_id = p1.id;

      const a1 = {
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: round.id,
        round_cycle: 1,
        participant_id: p1.id,
        puzzle_id: puzzles[0].id,
        status: 'correct',
        submitted_answer: 'sample',
        assigned_at: nowIso,
        deadline_at: new Date(Date.now() + 20_000).toISOString(),
        submitted_at: nowIso,
        validated_at: nowIso,
        is_correct: true,
        queue_position: 1,
      };
      const a2 = {
        id: crypto.randomUUID(),
        room_id: room.id,
        round_id: round.id,
        round_cycle: 1,
        participant_id: p2.id,
        puzzle_id: puzzles[1].id,
        status: 'correct',
        submitted_answer: 'sample',
        assigned_at: nowIso,
        deadline_at: new Date(Date.now() + 20_000).toISOString(),
        submitted_at: nowIso,
        validated_at: nowIso,
        is_correct: true,
        queue_position: 2,
      };

      state.rooms.push(room);
      state.rounds.push(round);
      state.participants.push(p1, p2, p3);
      state.buzz_attempts.push(a1, a2);
      state.eligible_queue.push(
        {
          id: crypto.randomUUID(),
          round_id: round.id,
          round_cycle: 1,
          participant_id: p1.id,
          buzz_attempt_id: a1.id,
          queue_position: 1,
          status: 'active',
          created_at: nowIso,
        },
        {
          id: crypto.randomUUID(),
          round_id: round.id,
          round_cycle: 1,
          participant_id: p2.id,
          buzz_attempt_id: a2.id,
          queue_position: 2,
          status: 'waiting',
          created_at: nowIso,
        },
      );
      state.score_events.push(
        {
          id: crypto.randomUUID(),
          room_id: room.id,
          participant_id: p1.id,
          round_id: round.id,
          buzz_attempt_id: a1.id,
          points: 5,
          reason: 'test_mode_seed',
          created_at: nowIso,
        },
        {
          id: crypto.randomUUID(),
          room_id: room.id,
          participant_id: p2.id,
          round_id: round.id,
          buzz_attempt_id: a2.id,
          points: 5,
          reason: 'test_mode_seed',
          created_at: nowIso,
        },
      );
      saveState();
      return sendJson(res, 200, room);
    }

    const hostSnapByIdMatch = pathname.match(/^\/api\/host\/rooms\/id\/([^/]+)$/);
    if (req.method === 'GET' && hostSnapByIdMatch) {
      requireAdmin(req);
      const roomId = decodeURIComponent(hostSnapByIdMatch[1]);
      const room = state.rooms.find((r) => r.id === roomId);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
      return sendJson(res, 200, buildHostSnapshot(room));
    }

    const hostSnapByCodeMatch = pathname.match(/^\/api\/host\/rooms\/code\/([^/]+)$/);
    if (req.method === 'GET' && hostSnapByCodeMatch) {
      requireAdmin(req);
      const code = decodeURIComponent(hostSnapByCodeMatch[1]).trim().toUpperCase();
      const room = state.rooms.find((r) => r.room_code === code);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');
      return sendJson(res, 200, buildHostSnapshot(room));
    }

    const hostActionMatch = pathname.match(/^\/api\/host\/rooms\/([^/]+)\/([a-z-]+)$/);
    if (req.method === 'POST' && hostActionMatch) {
      requireAdmin(req);
      const roomId = decodeURIComponent(hostActionMatch[1]);
      const action = hostActionMatch[2];
      const room = state.rooms.find((r) => r.id === roomId);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Room not found.');

      const nowIso = new Date().toISOString();
      let round = getLatestRound(room.id);

      if (action === 'open-buzzer') {
        if (room.status !== 'open') {
          throw new ApiError(409, 'ROOM_NOT_OPEN', 'Open the room first before opening the buzzer.');
        }
        if (!round) {
          round = {
            id: crypto.randomUUID(),
            room_id: room.id,
            round_number: 1,
            active_cycle: 1,
            status: 'open',
            opened_at: nowIso,
            closed_at: null,
            current_priority_participant_id: null,
            created_at: nowIso,
          };
          state.rounds.push(round);
        } else if (round.status === 'completed') {
          throw new ApiError(
            409,
            'ROUND_COMPLETED',
            'This round is already completed. Start Next Round to open the buzzer.',
          );
        } else {
          round.status = 'open';
          round.opened_at = round.opened_at || nowIso;
          round.closed_at = null;
        }
        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          event_type: 'buzzer_opened',
          participant_id: null,
          metadata: { round_number: round.round_number },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, round);
      }

      if (action === 'close-buzzer') {
        if (!round) throw new ApiError(404, 'ROUND_NOT_FOUND', 'No active round found.');
        if (round.status === 'open') {
          round.status = 'closed';
          round.closed_at = nowIso;
          expireStaleAttempts(round);
          state.room_events.push({
            id: crypto.randomUUID(),
            room_id: room.id,
            round_id: round.id,
            event_type: 'buzzer_closed',
            participant_id: null,
            metadata: { round_number: round.round_number },
            created_at: nowIso,
          });
          saveState();
          broadcastRoom(room.id);
        }
        return sendJson(res, 200, round);
      }

      if (action === 'reset-round') {
        if (!round) throw new ApiError(404, 'ROUND_NOT_FOUND', 'No round found.');
        for (const eq of state.eligible_queue) {
          if (
            eq.round_id === round.id &&
            eq.round_cycle === round.active_cycle &&
            (eq.status === 'active' || eq.status === 'waiting')
          ) {
            eq.status = 'skipped';
          }
        }
        for (const att of state.buzz_attempts) {
          if (
            att.round_id === round.id &&
            att.round_cycle === round.active_cycle &&
            att.status === 'pending'
          ) {
            att.status = 'expired';
            att.validated_at = nowIso;
            att.is_correct = false;
          }
        }
        round.status = 'waiting';
        round.active_cycle += 1;
        round.opened_at = null;
        round.closed_at = nowIso;
        round.current_priority_participant_id = null;
        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          event_type: 'round_reset',
          participant_id: null,
          metadata: { round_number: round.round_number, new_cycle: round.active_cycle },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, round);
      }

      if (action === 'next-round') {
        if (round && round.status === 'open') {
          throw new ApiError(
            409,
            'ROUND_STILL_OPEN',
            'Close the current round buzzer before starting the next round.',
          );
        }
        if (round && round.status === 'waiting') {
          round.status = 'closed';
          round.closed_at = nowIso;
        }
        const nextNum = (round?.round_number ?? 0) + 1;
        const newRound = {
          id: crypto.randomUUID(),
          room_id: room.id,
          round_number: nextNum,
          active_cycle: 1,
          status: 'waiting',
          opened_at: null,
          closed_at: null,
          current_priority_participant_id: null,
          created_at: nowIso,
        };
        state.rounds.push(newRound);
        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: newRound.id,
          event_type: 'round_created',
          participant_id: null,
          metadata: { round_number: nextNum },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, newRound);
      }

      if (action === 'record-outcome') {
        const body = await readJsonBody(req);
        const outcome = body.outcome;
        if (!['correct', 'incorrect', 'skipped'].includes(outcome)) {
          throw new ApiError(400, 'INVALID_OUTCOME', 'Outcome must be correct, incorrect, or skipped.');
        }
        if (!round) throw new ApiError(404, 'ROUND_NOT_FOUND', 'No round found.');
        const active = state.eligible_queue
          .filter(
            (eq) =>
              eq.round_id === round.id &&
              eq.round_cycle === round.active_cycle &&
              eq.status === 'active',
          )
          .sort((a, b) => a.queue_position - b.queue_position)[0];
        if (!active) {
          throw new ApiError(
            409,
            'NO_PRIORITY_PARTICIPANT',
            'There is no eligible participant at the front of the queue.',
          );
        }
        const p = state.participants.find((x) => x.id === active.participant_id);
        active.status = outcome;
        state.round_results.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          participant_id: p.id,
          team_name: p.team_name,
          result: outcome,
          created_at: nowIso,
        });

        if (outcome === 'correct') {
          round.status = 'completed';
          round.closed_at = nowIso;
          round.current_priority_participant_id = null;
          for (const att of state.buzz_attempts) {
            if (
              att.round_id === round.id &&
              att.round_cycle === round.active_cycle &&
              att.status === 'pending'
            ) {
              att.status = 'expired';
              att.validated_at = nowIso;
              att.is_correct = false;
            }
          }
        } else {
          const next = state.eligible_queue
            .filter(
              (eq) =>
                eq.round_id === round.id &&
                eq.round_cycle === round.active_cycle &&
                eq.status === 'waiting',
            )
            .sort((a, b) => a.queue_position - b.queue_position)[0];
          if (next) {
            next.status = 'active';
            round.current_priority_participant_id = next.participant_id;
          } else {
            round.current_priority_participant_id = null;
          }
        }

        state.room_events.push({
          id: crypto.randomUUID(),
          room_id: room.id,
          round_id: round.id,
          event_type: `main_quiz_${outcome}`,
          participant_id: p.id,
          metadata: { queue_position: active.queue_position, team_name: p.team_name },
          created_at: nowIso,
        });
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, round);
      }

      if (action === 'disqualify') {
        const body = await readJsonBody(req);
        const p = state.participants.find(
          (x) => x.id === body.participantId && x.room_id === room.id,
        );
        if (!p) throw new ApiError(404, 'PARTICIPANT_NOT_FOUND', 'Participant not found.');
        p.is_disqualified = Boolean(body.disqualify);
        if (p.is_disqualified && round) {
          const entry = state.eligible_queue.find(
            (eq) =>
              eq.round_id === round.id &&
              eq.round_cycle === round.active_cycle &&
              eq.participant_id === p.id &&
              (eq.status === 'active' || eq.status === 'waiting'),
          );
          if (entry) {
            const wasActive = entry.status === 'active';
            entry.status = 'disqualified';
            if (wasActive) {
              const next = state.eligible_queue
                .filter(
                  (eq) =>
                    eq.round_id === round.id &&
                    eq.round_cycle === round.active_cycle &&
                    eq.status === 'waiting',
                )
                .sort((a, b) => a.queue_position - b.queue_position)[0];
              if (next) {
                next.status = 'active';
                round.current_priority_participant_id = next.participant_id;
              } else {
                round.current_priority_participant_id = null;
              }
            }
          }
        }
        saveState();
        broadcastRoom(room.id);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err instanceof ApiError) {
      return sendJson(res, err.status, { error: err.message, code: err.code });
    }
    console.error('[local-coordinator]', err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`BUZZR Local LAN Coordinator listening at http://${HOST}:${PORT}`);
});
