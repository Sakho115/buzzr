import { PUZZLE_BANK } from '../../../server/puzzles.mjs';
import type {
  AdminDashboardStats,
  AdminUser,
  BuzzAttemptStatus,
  BuzzRequestResult,
  ConnectionStatus,
  CreateRoomInput,
  EligibleQueueDisplayItem,
  HealthCheckItem,
  HealthCheckReport,
  HostRoomSnapshot,
  MainQuizOutcome,
  Participant,
  ParticipantSnapshot,
  PuzzlePrompt,
  QueueEntryStatus,
  Room,
  RoomEventRecord,
  RoomPublicInfo,
  RoomStatus,
  Round,
  RoundResultRecord,
  ScoreEventRecord,
  SubmitAnswerResult,
} from '../../types/buzzr';
import { ADMIN_PASSWORD } from '../adminAuth';
import { generateRoomCode, generateSessionSecret, isAnswerMatch } from '../answerNormalization';
import type { BuzzrBackend, RealtimeChannelState } from './interface';

const DB_KEY = 'buzzr_local_sandbox_db_v1';
const ADMIN_KEY = 'buzzr_local_sandbox_admin_v1';
const CHANNEL_NAME = 'buzzr_local_sandbox_sync';

interface StoredParticipant extends Participant {
  session_secret: string;
}

interface StoredAttempt {
  id: string;
  room_id: string;
  round_id: string;
  round_cycle: number;
  participant_id: string;
  puzzle_id: string;
  status: BuzzAttemptStatus;
  submitted_answer: string | null;
  assigned_at: string;
  deadline_at: string;
  submitted_at: string | null;
  validated_at: string | null;
  is_correct: boolean | null;
  queue_position: number | null;
}

interface StoredQueueItem {
  id: string;
  round_id: string;
  round_cycle: number;
  participant_id: string;
  buzz_attempt_id: string;
  queue_position: number;
  status: QueueEntryStatus;
  created_at: string;
}

interface SandboxDb {
  rooms: Room[];
  participants: StoredParticipant[];
  rounds: Round[];
  buzz_attempts: StoredAttempt[];
  eligible_queue: StoredQueueItem[];
  round_results: RoundResultRecord[];
  score_events: Array<ScoreEventRecord & { buzz_attempt_id?: string | null }>;
  room_events: RoomEventRecord[];
}

const SANDBOX_PUZZLES = PUZZLE_BANK.map((p, idx) => ({
  id: `puzzle-${String(idx + 1).padStart(3, '0')}`,
  ...p,
  is_active: true,
}));
const puzzleById = new Map(SANDBOX_PUZZLES.map((p) => [p.id, p]));

function createEmptyDb(): SandboxDb {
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

function loadDb(): SandboxDb {
  try {
    const raw = window.localStorage.getItem(DB_KEY);
    if (!raw) return createEmptyDb();
    return JSON.parse(raw) as SandboxDb;
  } catch {
    return createEmptyDb();
  }
}

function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class LocalSandboxBackend implements BuzzrBackend {
  readonly mode = 'local-sandbox' as const;
  private authListeners = new Set<(user: AdminUser | null) => void>();
  private localSubscribers = new Map<string, Set<() => void>>();
  private bc: BroadcastChannel | null = null;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(CHANNEL_NAME);
      this.bc.onmessage = (ev) => {
        const roomId = (ev.data as { roomId?: string })?.roomId;
        if (roomId) {
          this.notifyLocal(roomId);
        }
      };
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (ev) => {
        if (ev.key === DB_KEY) {
          for (const roomId of this.localSubscribers.keys()) {
            this.notifyLocal(roomId);
          }
        }
      });
    }
  }

  private notifyLocal(roomId: string): void {
    const subs = this.localSubscribers.get(roomId);
    if (!subs) return;
    for (const cb of subs) cb();
  }

  private saveDb(db: SandboxDb, notifyRoomId?: string): void {
    try {
      window.localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch {
      // ignore
    }
    if (notifyRoomId) {
      this.notifyLocal(notifyRoomId);
      this.bc?.postMessage({ roomId: notifyRoomId });
    }
  }

  private requireAdminSync(): AdminUser {
    try {
      const raw = window.localStorage.getItem(ADMIN_KEY);
      if (raw) return JSON.parse(raw) as AdminUser;
    } catch {
      // ignore
    }
    throw new Error('UNAUTHORIZED: Administrator privileges required.');
  }

  private expireAttempts(db: SandboxDb, round: Round | null): boolean {
    if (!round) return false;
    const now = Date.now();
    let changed = false;
    for (const att of db.buzz_attempts) {
      if (
        att.round_id === round.id &&
        att.round_cycle === round.active_cycle &&
        att.status === 'pending' &&
        now > new Date(att.deadline_at).getTime()
      ) {
        att.status = 'expired';
        att.validated_at = new Date().toISOString();
        att.is_correct = false;
        changed = true;
      }
    }
    return changed;
  }

  async getAdminUser(): Promise<AdminUser | null> {
    try {
      const raw = window.localStorage.getItem(ADMIN_KEY);
      return raw ? (JSON.parse(raw) as AdminUser) : null;
    } catch {
      return null;
    }
  }

  async signInAdmin(password: string): Promise<AdminUser> {
    if (password !== ADMIN_PASSWORD) {
      throw new Error('Incorrect password.');
    }
    const user: AdminUser = { id: 'sandbox-admin', email: 'Admin', role: 'admin' };
    window.localStorage.setItem(ADMIN_KEY, JSON.stringify(user));
    for (const cb of this.authListeners) cb(user);
    return user;
  }

  async signOutAdmin(): Promise<void> {
    window.localStorage.removeItem(ADMIN_KEY);
    for (const cb of this.authListeners) cb(null);
  }

  onAdminAuthChange(callback: (user: AdminUser | null) => void): () => void {
    this.authListeners.add(callback);
    return () => {
      this.authListeners.delete(callback);
    };
  }

  async getAdminDashboardStats(): Promise<AdminDashboardStats> {
    this.requireAdminSync();
    const db = loadDb();
    const realIds = new Set(db.rooms.filter((r) => !r.is_test_room).map((r) => r.id));
    return {
      total_rooms: realIds.size,
      active_rooms: db.rooms.filter((r) => !r.is_test_room && r.status === 'open').length,
      total_participants: db.participants.filter((p) => realIds.has(p.room_id)).length,
      total_completed_rounds: db.rounds.filter(
        (rd) => realIds.has(rd.room_id ?? '') && rd.status === 'completed',
      ).length,
      total_english_points_awarded: db.score_events
        .filter((se) => realIds.has(se.room_id))
        .reduce((sum, se) => sum + se.points, 0),
      test_rooms_count: db.rooms.filter((r) => r.is_test_room).length,
    };
  }

  async listRooms(): Promise<Room[]> {
    this.requireAdminSync();
    return loadDb().rooms.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createRoom(input: CreateRoomInput): Promise<Room> {
    const admin = this.requireAdminSync();
    const db = loadDb();
    const code = input.room_code.trim().toUpperCase();
    if (db.rooms.some((r) => r.room_code === code)) {
      throw new Error(`DUPLICATE_ROOM_CODE: Room code "${code}" is already in use.`);
    }
    const nowIso = new Date().toISOString();
    const room: Room = {
      id: uid(),
      name: input.name.trim(),
      room_code: code,
      description: input.description?.trim() || null,
      status: input.status,
      max_participants: input.max_participants ?? null,
      puzzle_timer_seconds: input.puzzle_timer_seconds,
      english_points: input.english_points,
      is_test_room: Boolean(input.is_test_room),
      created_by: admin.id,
      created_at: nowIso,
      updated_at: nowIso,
    };
    db.rooms.push(room);
    db.rounds.push({
      id: uid(),
      room_id: room.id,
      round_number: 1,
      active_cycle: 1,
      status: 'waiting',
      opened_at: null,
      closed_at: null,
      current_priority_participant_id: null,
      created_at: nowIso,
    });
    db.room_events.push({
      id: uid(),
      room_id: room.id,
      round_id: null,
      event_type: 'room_created',
      participant_id: null,
      metadata: { room_code: room.room_code },
      created_at: nowIso,
    });
    this.saveDb(db, room.id);
    return room;
  }

  async updateRoomStatus(roomId: string, status: RoomStatus): Promise<Room> {
    this.requireAdminSync();
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) throw new Error('ROOM_NOT_FOUND: Room not found.');
    const nowIso = new Date().toISOString();
    room.status = status;
    room.updated_at = nowIso;
    if (status === 'closed') {
      for (const rd of db.rounds) {
        if (rd.room_id === room.id && rd.status === 'open') {
          rd.status = 'closed';
          rd.closed_at = nowIso;
        }
      }
    }
    db.room_events.push({
      id: uid(),
      room_id: room.id,
      round_id: null,
      event_type: 'room_status_changed',
      participant_id: null,
      metadata: { status },
      created_at: nowIso,
    });
    this.saveDb(db, room.id);
    return room;
  }

  async deleteRoom(roomId: string): Promise<void> {
    this.requireAdminSync();
    const db = loadDb();
    db.rooms = db.rooms.filter((r) => r.id !== roomId);
    db.participants = db.participants.filter((p) => p.room_id !== roomId);
    const rIds = new Set(db.rounds.filter((rd) => rd.room_id === roomId).map((rd) => rd.id));
    db.rounds = db.rounds.filter((rd) => rd.room_id !== roomId);
    db.buzz_attempts = db.buzz_attempts.filter((a) => a.room_id !== roomId);
    db.eligible_queue = db.eligible_queue.filter((eq) => !rIds.has(eq.round_id));
    db.round_results = db.round_results.filter((rr) => rr.room_id !== roomId);
    db.score_events = db.score_events.filter((se) => se.room_id !== roomId);
    db.room_events = db.room_events.filter((re) => re.room_id !== roomId);
    this.saveDb(db, roomId);
  }

  private buildSnapshot(db: SandboxDb, room: Room): HostRoomSnapshot {
    const rounds = db.rounds
      .filter((r) => r.room_id === room.id)
      .sort((a, b) => b.round_number - a.round_number);
    const currentRound = rounds[0] ?? null;
    if (this.expireAttempts(db, currentRound)) {
      this.saveDb(db);
    }

    const participants: Participant[] = db.participants
      .filter((p) => p.room_id === room.id)
      .map((p) => {
        const rest = { ...p } as Partial<StoredParticipant>;
        delete rest.session_secret;
        return rest as Participant;
      })
      .sort(
        (a, b) =>
          b.total_english_points - a.total_english_points ||
          (a.created_at ?? '').localeCompare(b.created_at ?? ''),
      );
    const pById = new Map(participants.map((p) => [p.id, p]));
    const rNumById = new Map(rounds.map((r) => [r.id, r.round_number]));

    const activeQueue: EligibleQueueDisplayItem[] = currentRound
      ? db.eligible_queue
          .filter(
            (eq) =>
              eq.round_id === currentRound.id &&
              eq.round_cycle === currentRound.active_cycle &&
              (eq.status === 'active' || eq.status === 'waiting'),
          )
          .sort((a, b) => a.queue_position - b.queue_position)
          .map((eq) => ({
            queue_position: eq.queue_position,
            participant_id: eq.participant_id,
            name: pById.get(eq.participant_id)?.name ?? 'Unknown',
            team_name: pById.get(eq.participant_id)?.team_name ?? 'Unknown',
            status: eq.status,
            created_at: eq.created_at,
          }))
      : [];

    const roundAttempts = currentRound
      ? db.buzz_attempts
          .filter(
            (a) => a.round_id === currentRound.id && a.round_cycle === currentRound.active_cycle,
          )
          .map((a) => ({
            id: a.id,
            participant_id: a.participant_id,
            participant_name: pById.get(a.participant_id)?.name ?? 'Unknown',
            team_name: pById.get(a.participant_id)?.team_name ?? 'Unknown',
            status: a.status,
            assigned_at: a.assigned_at,
            deadline_at: a.deadline_at,
            submitted_at: a.submitted_at,
            queue_position: a.queue_position,
          }))
      : [];

    return {
      room,
      current_round: currentRound,
      rounds,
      participants,
      active_queue: activeQueue,
      round_attempts: roundAttempts,
      round_results: db.round_results
        .filter((rr) => rr.room_id === room.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((rr) => ({
          ...rr,
          participant_name: pById.get(rr.participant_id)?.name ?? 'Unknown',
          round_number: rNumById.get(rr.round_id),
        })),
      score_events: db.score_events
        .filter((se) => se.room_id === room.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      room_events: db.room_events
        .filter((re) => re.room_id === room.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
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

  async getHostRoomSnapshotById(roomId: string): Promise<HostRoomSnapshot> {
    this.requireAdminSync();
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) throw new Error('ROOM_NOT_FOUND: Room not found.');
    return this.buildSnapshot(db, room);
  }

  async getHostRoomSnapshotByCode(roomCode: string): Promise<HostRoomSnapshot> {
    this.requireAdminSync();
    const db = loadDb();
    const code = roomCode.trim().toUpperCase();
    const room = db.rooms.find((r) => r.room_code === code);
    if (!room) throw new Error('ROOM_NOT_FOUND: Room not found.');
    return this.buildSnapshot(db, room);
  }

  async openBuzzer(roomId: string): Promise<Round> {
    this.requireAdminSync();
    const db = loadDb();
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) throw new Error('ROOM_NOT_FOUND: Room not found.');
    if (room.status !== 'open') {
      throw new Error('ROOM_NOT_OPEN: Open the room first before opening the buzzer.');
    }
    const nowIso = new Date().toISOString();
    let round = db.rounds
      .filter((r) => r.room_id === room.id)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round) {
      round = {
        id: uid(),
        room_id: room.id,
        round_number: 1,
        active_cycle: 1,
        status: 'open',
        opened_at: nowIso,
        closed_at: null,
        current_priority_participant_id: null,
        created_at: nowIso,
      };
      db.rounds.push(round);
    } else if (round.status === 'completed') {
      throw new Error('ROUND_COMPLETED: This round is already completed. Start Next Round first.');
    } else {
      round.status = 'open';
      round.opened_at = round.opened_at || nowIso;
      round.closed_at = null;
    }
    this.saveDb(db, room.id);
    return round;
  }

  async closeBuzzer(roomId: string): Promise<Round> {
    this.requireAdminSync();
    const db = loadDb();
    const round = db.rounds
      .filter((r) => r.room_id === roomId)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round) throw new Error('ROUND_NOT_FOUND: No round found.');
    if (round.status === 'open') {
      round.status = 'closed';
      round.closed_at = new Date().toISOString();
      this.expireAttempts(db, round);
      this.saveDb(db, roomId);
    }
    return round;
  }

  async resetRound(roomId: string): Promise<Round> {
    this.requireAdminSync();
    const db = loadDb();
    const round = db.rounds
      .filter((r) => r.room_id === roomId)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round) throw new Error('ROUND_NOT_FOUND: No round found.');
    const nowIso = new Date().toISOString();
    for (const eq of db.eligible_queue) {
      if (
        eq.round_id === round.id &&
        eq.round_cycle === round.active_cycle &&
        (eq.status === 'active' || eq.status === 'waiting')
      ) {
        eq.status = 'skipped';
      }
    }
    for (const att of db.buzz_attempts) {
      if (att.round_id === round.id && att.round_cycle === round.active_cycle && att.status === 'pending') {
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
    this.saveDb(db, roomId);
    return round;
  }

  async nextRound(roomId: string): Promise<Round> {
    this.requireAdminSync();
    const db = loadDb();
    const round = db.rounds
      .filter((r) => r.room_id === roomId)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (round && round.status === 'open') {
      throw new Error('ROUND_STILL_OPEN: Close the current round buzzer before starting the next round.');
    }
    const nowIso = new Date().toISOString();
    if (round && round.status === 'waiting') {
      round.status = 'closed';
      round.closed_at = nowIso;
    }
    const newRound: Round = {
      id: uid(),
      room_id: roomId,
      round_number: (round?.round_number ?? 0) + 1,
      active_cycle: 1,
      status: 'waiting',
      opened_at: null,
      closed_at: null,
      current_priority_participant_id: null,
      created_at: nowIso,
    };
    db.rounds.push(newRound);
    this.saveDb(db, roomId);
    return newRound;
  }

  async recordPriorityOutcome(roomId: string, outcome: MainQuizOutcome): Promise<Round> {
    this.requireAdminSync();
    const db = loadDb();
    const round = db.rounds
      .filter((r) => r.room_id === roomId)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round) throw new Error('ROUND_NOT_FOUND: No round found.');
    const active = db.eligible_queue
      .filter((eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle && eq.status === 'active')
      .sort((a, b) => a.queue_position - b.queue_position)[0];
    if (!active) throw new Error('NO_PRIORITY_PARTICIPANT: No eligible participant at front of queue.');
    const p = db.participants.find((x) => x.id === active.participant_id)!;
    const nowIso = new Date().toISOString();
    active.status = outcome;
    db.round_results.push({
      id: uid(),
      room_id: roomId,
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
    } else {
      const next = db.eligible_queue
        .filter((eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle && eq.status === 'waiting')
        .sort((a, b) => a.queue_position - b.queue_position)[0];
      if (next) {
        next.status = 'active';
        round.current_priority_participant_id = next.participant_id;
      } else {
        round.current_priority_participant_id = null;
      }
    }
    this.saveDb(db, roomId);
    return round;
  }

  async disqualifyParticipant(roomId: string, participantId: string, disqualify: boolean): Promise<void> {
    this.requireAdminSync();
    const db = loadDb();
    const p = db.participants.find((x) => x.id === participantId && x.room_id === roomId);
    if (!p) return;
    p.is_disqualified = disqualify;
    if (disqualify) {
      const round = db.rounds
        .filter((r) => r.room_id === roomId)
        .sort((a, b) => b.round_number - a.round_number)[0];
      if (round) {
        const entry = db.eligible_queue.find(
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
            const next = db.eligible_queue
              .filter((eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle && eq.status === 'waiting')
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
    }
    this.saveDb(db, roomId);
  }

  async resetTestMode(): Promise<Room> {
    const admin = this.requireAdminSync();
    const db = loadDb();
    const testIds = new Set(db.rooms.filter((r) => r.is_test_room).map((r) => r.id));
    db.rooms = db.rooms.filter((r) => !r.is_test_room);
    db.participants = db.participants.filter((p) => !testIds.has(p.room_id));
    const rIds = new Set(db.rounds.filter((rd) => testIds.has(rd.room_id ?? '')).map((rd) => rd.id));
    db.rounds = db.rounds.filter((rd) => !testIds.has(rd.room_id ?? ''));
    db.buzz_attempts = db.buzz_attempts.filter((a) => !testIds.has(a.room_id));
    db.eligible_queue = db.eligible_queue.filter((eq) => !rIds.has(eq.round_id));
    db.round_results = db.round_results.filter((rr) => !testIds.has(rr.room_id));
    db.score_events = db.score_events.filter((se) => !testIds.has(se.room_id));
    db.room_events = db.room_events.filter((re) => !testIds.has(re.room_id));

    const nowIso = new Date().toISOString();
    const room: Room = {
      id: uid(),
      name: 'Event-Day Rehearsal Room',
      room_code: 'TESTBUZZ',
      description: 'Isolated test-mode room for pre-event simulation (local browser fallback).',
      status: 'open',
      max_participants: 50,
      puzzle_timer_seconds: 20,
      english_points: 5,
      is_test_room: true,
      created_by: admin.id,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const p1: StoredParticipant = {
      id: uid(),
      room_id: room.id,
      name: 'Rahul (Sample)',
      team_name: 'Team Alpha',
      session_secret: 'test-alpha',
      connection_status: 'online',
      total_english_points: 5,
      is_disqualified: false,
      created_at: nowIso,
    };
    const p2: StoredParticipant = {
      id: uid(),
      room_id: room.id,
      name: 'Priya (Sample)',
      team_name: 'Team Beta',
      session_secret: 'test-beta',
      connection_status: 'online',
      total_english_points: 5,
      is_disqualified: false,
      created_at: nowIso,
    };
    const round: Round = {
      id: uid(),
      room_id: room.id,
      round_number: 1,
      active_cycle: 1,
      status: 'open',
      opened_at: nowIso,
      closed_at: null,
      current_priority_participant_id: p1.id,
      created_at: nowIso,
    };
    const a1Id = uid();
    const a2Id = uid();
    db.rooms.push(room);
    db.rounds.push(round);
    db.participants.push(p1, p2);
    db.buzz_attempts.push(
      {
        id: a1Id,
        room_id: room.id,
        round_id: round.id,
        round_cycle: 1,
        participant_id: p1.id,
        puzzle_id: SANDBOX_PUZZLES[0].id,
        status: 'correct',
        submitted_answer: 'sample',
        assigned_at: nowIso,
        deadline_at: new Date(Date.now() + 20_000).toISOString(),
        submitted_at: nowIso,
        validated_at: nowIso,
        is_correct: true,
        queue_position: 1,
      },
      {
        id: a2Id,
        room_id: room.id,
        round_id: round.id,
        round_cycle: 1,
        participant_id: p2.id,
        puzzle_id: SANDBOX_PUZZLES[1].id,
        status: 'correct',
        submitted_answer: 'sample',
        assigned_at: nowIso,
        deadline_at: new Date(Date.now() + 20_000).toISOString(),
        submitted_at: nowIso,
        validated_at: nowIso,
        is_correct: true,
        queue_position: 2,
      },
    );
    db.eligible_queue.push(
      {
        id: uid(),
        round_id: round.id,
        round_cycle: 1,
        participant_id: p1.id,
        buzz_attempt_id: a1Id,
        queue_position: 1,
        status: 'active',
        created_at: nowIso,
      },
      {
        id: uid(),
        round_id: round.id,
        round_cycle: 1,
        participant_id: p2.id,
        buzz_attempt_id: a2Id,
        queue_position: 2,
        status: 'waiting',
        created_at: nowIso,
      },
    );
    db.score_events.push(
      { id: uid(), room_id: room.id, participant_id: p1.id, round_id: round.id, buzz_attempt_id: a1Id, points: 5, reason: 'test_mode_seed', created_at: nowIso },
      { id: uid(), room_id: room.id, participant_id: p2.id, round_id: round.id, buzz_attempt_id: a2Id, points: 5, reason: 'test_mode_seed', created_at: nowIso },
    );
    this.saveDb(db, room.id);
    return room;
  }

  async runSystemHealthCheck(): Promise<HealthCheckReport> {
    const items: HealthCheckItem[] = [];
    const admin = await this.getAdminUser();

    items.push({
      key: 'database',
      label: 'Database connectivity',
      status: 'fail',
      detail: 'Supabase is NOT configured — running in browser-only Local Development Fallback.',
    });
    items.push({
      key: 'realtime',
      label: 'Realtime connectivity',
      status: typeof BroadcastChannel !== 'undefined' ? 'pass' : 'fail',
      detail: 'Local same-browser BroadcastChannel active (cross-device sync requires Supabase or Local Coordinator).',
    });
    items.push({
      key: 'auth',
      label: 'Authentication status',
      status: admin ? 'pass' : 'fail',
      detail: admin ? `Local dev admin signed in (${admin.email}).` : 'Not signed in.',
    });

    if (!admin) {
      for (const [key, label] of [
        ['room_access', 'Room access'],
        ['participant_registration', 'Participant registration'],
        ['buzzer_submission', 'Buzzer submission'],
        ['host_queue_sync', 'Host queue synchronization'],
      ] as const) {
        items.push({ key, label, status: 'skipped', detail: 'Sign in first.' });
      }
      return { checkedAt: new Date().toISOString(), overallOk: false, items };
    }

    let probe: Room | null = null;
    try {
      probe = await this.createRoom({
        name: 'Diagnostic Probe Room',
        room_code: `HL${generateRoomCode(4)}`,
        puzzle_timer_seconds: 20,
        english_points: 5,
        status: 'open',
        is_test_room: true,
      });
      await this.openBuzzer(probe.id);
      const pub = await this.getRoomPublicInfo(probe.room_code);
      items.push({
        key: 'room_access',
        label: 'Room access',
        status: pub.found ? 'pass' : 'fail',
        detail: `Probe room ${probe.room_code} created in local storage.`,
      });
      const secret = generateSessionSecret();
      const joined = await this.joinRoom({
        roomCode: probe.room_code,
        name: 'Probe',
        teamName: 'Diag',
        sessionSecret: secret,
      });
      items.push({
        key: 'participant_registration',
        label: 'Participant registration',
        status: 'pass',
        detail: 'Local participant registration succeeded.',
      });
      const buzz = await this.requestBuzz({ participantId: joined.participant.id, sessionSecret: secret });
      await this.submitPuzzleAnswer({
        attemptId: buzz.attempt.id,
        participantId: joined.participant.id,
        sessionSecret: secret,
        answer: '__probe__',
      });
      items.push({
        key: 'buzzer_submission',
        label: 'Buzzer submission',
        status: 'pass',
        detail: `Assigned ${buzz.attempt.puzzle.category} puzzle and validated.`,
      });
      const snap = await this.getHostRoomSnapshotById(probe.id);
      items.push({
        key: 'host_queue_sync',
        label: 'Host queue synchronization',
        status: snap.stats.buzz_attempts === 1 ? 'pass' : 'fail',
        detail: 'Local host snapshot synchronized.',
      });
    } finally {
      if (probe) await this.deleteRoom(probe.id);
    }

    return { checkedAt: new Date().toISOString(), overallOk: false, items };
  }

  async getSafePuzzleCatalog(): Promise<PuzzlePrompt[]> {
    return SANDBOX_PUZZLES.map(({ id, category, difficulty, puzzle_content }) => ({
      id,
      category,
      difficulty,
      puzzle_content,
    }));
  }

  async getRoomPublicInfo(roomCode: string): Promise<{ found: boolean; room?: RoomPublicInfo }> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.room_code === roomCode.trim().toUpperCase());
    if (!room) return { found: false };
    return {
      found: true,
      room: {
        id: room.id,
        name: room.name,
        room_code: room.room_code,
        status: room.status,
        max_participants: room.max_participants,
        puzzle_timer_seconds: room.puzzle_timer_seconds,
        english_points: room.english_points,
        is_test_room: room.is_test_room,
        participant_count: db.participants.filter((p) => p.room_id === room.id).length,
      },
    };
  }

  async joinRoom(input: {
    roomCode: string;
    name: string;
    teamName: string;
    sessionSecret: string;
  }): Promise<{ participant: ParticipantSnapshot['participant']; room: RoomPublicInfo }> {
    const db = loadDb();
    const code = input.roomCode.trim().toUpperCase();
    const name = input.name.replace(/\s+/g, ' ').trim();
    const teamName = input.teamName.replace(/\s+/g, ' ').trim();
    const room = db.rooms.find((r) => r.room_code === code);
    if (!room) throw new Error(`ROOM_NOT_FOUND: No event room matches code "${code}".`);

    const existingToken = db.participants.find(
      (p) => p.room_id === room.id && p.session_secret === input.sessionSecret,
    );
    if (existingToken) {
      if (room.status === 'closed') throw new Error('ROOM_CLOSED: This event room has closed.');
      existingToken.connection_status = 'online';
      this.saveDb(db, room.id);
      return {
        participant: existingToken,
        room: {
          id: room.id,
          name: room.name,
          room_code: room.room_code,
          status: room.status,
          max_participants: room.max_participants,
          puzzle_timer_seconds: room.puzzle_timer_seconds,
          english_points: room.english_points,
          is_test_room: room.is_test_room,
        },
      };
    }

    if (room.status !== 'open') {
      throw new Error(`ROOM_NOT_OPEN: Room "${code}" is currently ${room.status}.`);
    }

    if (
      db.participants.some(
        (p) =>
          p.room_id === room.id &&
          p.name.toLowerCase() === name.toLowerCase() &&
          p.team_name.toLowerCase() === teamName.toLowerCase(),
      )
    ) {
      throw new Error(`DUPLICATE_PARTICIPANT: "${name}" on team "${teamName}" is already registered.`);
    }

    const nowIso = new Date().toISOString();
    const participant: StoredParticipant = {
      id: uid(),
      room_id: room.id,
      name,
      team_name: teamName,
      session_secret: input.sessionSecret,
      connection_status: 'online',
      total_english_points: 0,
      is_disqualified: false,
      created_at: nowIso,
      last_seen_at: nowIso,
    };
    db.participants.push(participant);
    this.saveDb(db, room.id);
    return {
      participant,
      room: {
        id: room.id,
        name: room.name,
        room_code: room.room_code,
        status: room.status,
        max_participants: room.max_participants,
        puzzle_timer_seconds: room.puzzle_timer_seconds,
        english_points: room.english_points,
        is_test_room: room.is_test_room,
      },
    };
  }

  async getParticipantState(input: {
    roomCode: string;
    participantId: string;
    sessionSecret: string;
  }): Promise<ParticipantSnapshot> {
    const db = loadDb();
    const room = db.rooms.find((r) => r.room_code === input.roomCode.trim().toUpperCase());
    if (!room) throw new Error('ROOM_NOT_FOUND: Room not found.');
    const p = db.participants.find(
      (x) =>
        x.id === input.participantId &&
        x.room_id === room.id &&
        x.session_secret === input.sessionSecret,
    );
    if (!p) throw new Error('UNAUTHORIZED_PARTICIPANT: Invalid participant session.');

    const round =
      db.rounds.filter((r) => r.room_id === room.id).sort((a, b) => b.round_number - a.round_number)[0] ??
      null;
    if (this.expireAttempts(db, round)) this.saveDb(db);

    const attempt = round
      ? db.buzz_attempts.find(
          (a) => a.round_id === round.id && a.round_cycle === round.active_cycle && a.participant_id === p.id,
        )
      : null;
    const pz = attempt ? puzzleById.get(attempt.puzzle_id) : null;
    const myQueue = round
      ? db.eligible_queue.find(
          (eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle && eq.participant_id === p.id,
        )
      : null;

    const pById = new Map(db.participants.filter((x) => x.room_id === room.id).map((x) => [x.id, x]));
    const activeQueue: EligibleQueueDisplayItem[] = round
      ? db.eligible_queue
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

    return {
      server_now: new Date().toISOString(),
      room: {
        id: room.id,
        name: room.name,
        room_code: room.room_code,
        status: room.status,
        max_participants: room.max_participants,
        puzzle_timer_seconds: room.puzzle_timer_seconds,
        english_points: room.english_points,
        is_test_room: room.is_test_room,
      },
      participant: p,
      round,
      attempt: attempt && pz
        ? {
            id: attempt.id,
            status: attempt.status,
            assigned_at: attempt.assigned_at,
            deadline_at: attempt.deadline_at,
            submitted_at: attempt.submitted_at,
            is_correct: attempt.is_correct,
            queue_position: attempt.queue_position,
            explanation: attempt.status !== 'pending' ? pz.explanation : null,
            puzzle: {
              id: pz.id,
              category: pz.category,
              difficulty: pz.difficulty,
              puzzle_content: pz.puzzle_content,
            },
          }
        : null,
      my_queue: myQueue ? { queue_position: myQueue.queue_position, status: myQueue.status } : null,
      active_queue: activeQueue,
    };
  }

  async setParticipantConnection(input: {
    participantId: string;
    sessionSecret: string;
    status: ConnectionStatus;
  }): Promise<void> {
    const db = loadDb();
    const p = db.participants.find(
      (x) => x.id === input.participantId && x.session_secret === input.sessionSecret,
    );
    if (!p) return;
    p.connection_status = input.status;
    this.saveDb(db, p.room_id);
  }

  async requestBuzz(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<BuzzRequestResult> {
    const db = loadDb();
    const p = db.participants.find(
      (x) => x.id === input.participantId && x.session_secret === input.sessionSecret,
    );
    if (!p) throw new Error('UNAUTHORIZED_PARTICIPANT: Invalid session.');
    if (p.is_disqualified) throw new Error('PARTICIPANT_DISQUALIFIED: You are disqualified.');
    const room = db.rooms.find((r) => r.id === p.room_id);
    if (!room || room.status !== 'open') throw new Error('ROOM_NOT_OPEN: Room is not open.');
    const round = db.rounds
      .filter((r) => r.room_id === room.id)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round || round.status !== 'open') throw new Error('ROUND_CLOSED: Buzzer is closed.');

    this.expireAttempts(db, round);
    const existing = db.buzz_attempts.find(
      (a) => a.round_id === round.id && a.round_cycle === round.active_cycle && a.participant_id === p.id,
    );
    if (existing) {
      const pz = puzzleById.get(existing.puzzle_id)!;
      return {
        server_now: new Date().toISOString(),
        already_existed: true,
        attempt: {
          id: existing.id,
          status: existing.status,
          assigned_at: existing.assigned_at,
          deadline_at: existing.deadline_at,
          submitted_at: existing.submitted_at,
          is_correct: existing.is_correct,
          queue_position: existing.queue_position,
          explanation: existing.status !== 'pending' ? pz.explanation : null,
          puzzle: {
            id: pz.id,
            category: pz.category,
            difficulty: pz.difficulty,
            puzzle_content: pz.puzzle_content,
          },
        },
      };
    }

    const used = new Set(
      db.buzz_attempts
        .filter((a) => a.round_id === round.id && a.round_cycle === round.active_cycle)
        .map((a) => a.puzzle_id),
    );
    const candidates = SANDBOX_PUZZLES.filter((pz) => !used.has(pz.id));
    const chosen = (candidates.length ? candidates : SANDBOX_PUZZLES)[
      Math.floor(Math.random() * (candidates.length || SANDBOX_PUZZLES.length))
    ];
    const nowMs = Date.now();
    const attempt: StoredAttempt = {
      id: uid(),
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
    db.buzz_attempts.push(attempt);
    this.saveDb(db, room.id);
    return {
      server_now: new Date(nowMs).toISOString(),
      already_existed: false,
      attempt: {
        id: attempt.id,
        status: attempt.status,
        assigned_at: attempt.assigned_at,
        deadline_at: attempt.deadline_at,
        submitted_at: null,
        is_correct: null,
        queue_position: null,
        explanation: null,
        puzzle: {
          id: chosen.id,
          category: chosen.category,
          difficulty: chosen.difficulty,
          puzzle_content: chosen.puzzle_content,
        },
      },
    };
  }

  async submitPuzzleAnswer(input: {
    attemptId: string;
    participantId: string;
    sessionSecret: string;
    answer: string;
  }): Promise<SubmitAnswerResult> {
    const db = loadDb();
    const p = db.participants.find(
      (x) => x.id === input.participantId && x.session_secret === input.sessionSecret,
    );
    if (!p) throw new Error('UNAUTHORIZED_PARTICIPANT: Invalid session.');
    const attempt = db.buzz_attempts.find(
      (a) => a.id === input.attemptId && a.participant_id === p.id,
    );
    if (!attempt) throw new Error('ATTEMPT_NOT_FOUND: Attempt not found.');
    const pz = puzzleById.get(attempt.puzzle_id)!;
    const room = db.rooms.find((r) => r.id === attempt.room_id)!;
    const round = db.rounds.find((r) => r.id === attempt.round_id)!;

    if (attempt.status !== 'pending') {
      return {
        already_submitted: true,
        status: attempt.status,
        is_correct: Boolean(attempt.is_correct),
        queue_position: attempt.queue_position,
        points_awarded: 0,
        total_english_points: p.total_english_points,
        explanation: pz.explanation,
        message: 'Your submission was already recorded.',
      };
    }

    const nowIso = new Date().toISOString();
    if (round.status !== 'open' || Date.now() > new Date(attempt.deadline_at).getTime()) {
      attempt.status = 'expired';
      attempt.submitted_at = nowIso;
      attempt.validated_at = nowIso;
      attempt.is_correct = false;
      this.saveDb(db, room.id);
      return {
        already_submitted: false,
        status: 'expired',
        is_correct: false,
        queue_position: null,
        points_awarded: 0,
        total_english_points: p.total_english_points,
        explanation: pz.explanation,
        message: "Time's up! Window expired.",
      };
    }

    const matched = isAnswerMatch(input.answer, pz.correct_answer, pz.accepted_answers);
    if (!matched) {
      attempt.status = 'incorrect';
      attempt.submitted_answer = input.answer.trim();
      attempt.submitted_at = nowIso;
      attempt.validated_at = nowIso;
      attempt.is_correct = false;
      this.saveDb(db, room.id);
      return {
        already_submitted: false,
        status: 'incorrect',
        is_correct: false,
        queue_position: null,
        points_awarded: 0,
        total_english_points: p.total_english_points,
        explanation: pz.explanation,
        message: 'Not quite! Wait for the next round.',
      };
    }

    const cycleQueue = db.eligible_queue.filter(
      (eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle,
    );
    const nextPos = cycleQueue.reduce((m, eq) => Math.max(m, eq.queue_position), 0) + 1;
    const hasActive = cycleQueue.some((eq) => eq.status === 'active');
    const qStatus: QueueEntryStatus = hasActive ? 'waiting' : 'active';

    attempt.status = 'correct';
    attempt.submitted_answer = input.answer.trim();
    attempt.submitted_at = nowIso;
    attempt.validated_at = nowIso;
    attempt.is_correct = true;
    attempt.queue_position = nextPos;

    db.eligible_queue.push({
      id: uid(),
      round_id: round.id,
      round_cycle: round.active_cycle,
      participant_id: p.id,
      buzz_attempt_id: attempt.id,
      queue_position: nextPos,
      status: qStatus,
      created_at: nowIso,
    });
    if (qStatus === 'active') round.current_priority_participant_id = p.id;

    let awarded = 0;
    if (!db.score_events.some((se) => se.buzz_attempt_id === attempt.id) && room.english_points > 0) {
      awarded = room.english_points;
      db.score_events.push({
        id: uid(),
        room_id: room.id,
        participant_id: p.id,
        round_id: round.id,
        buzz_attempt_id: attempt.id,
        points: awarded,
        reason: 'english_challenge_solved',
        created_at: nowIso,
      });
      p.total_english_points += awarded;
    }

    this.saveDb(db, room.id);
    return {
      already_submitted: false,
      status: 'correct',
      is_correct: true,
      queue_position: nextPos,
      points_awarded: awarded,
      total_english_points: p.total_english_points,
      explanation: pz.explanation,
      message: 'Correct! You are qualified in the answer queue.',
    };
  }

  async withdrawFromQueue(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<void> {
    const db = loadDb();
    const p = db.participants.find(
      (x) => x.id === input.participantId && x.session_secret === input.sessionSecret,
    );
    if (!p) return;
    const round = db.rounds
      .filter((r) => r.room_id === p.room_id)
      .sort((a, b) => b.round_number - a.round_number)[0];
    if (!round) return;
    const entry = db.eligible_queue.find(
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
        const next = db.eligible_queue
          .filter((eq) => eq.round_id === round.id && eq.round_cycle === round.active_cycle && eq.status === 'waiting')
          .sort((a, b) => a.queue_position - b.queue_position)[0];
        if (next) {
          next.status = 'active';
          round.current_priority_participant_id = next.participant_id;
        } else {
          round.current_priority_participant_id = null;
        }
      }
      this.saveDb(db, p.room_id);
    }
  }

  subscribeParticipantRoom({
    roomId,
    onInvalidate,
    onConnectionChange,
  }: {
    roomId: string;
    participantId: string;
    name: string;
    teamName: string;
    onInvalidate: () => void;
    onConnectionChange: (state: RealtimeChannelState) => void;
  }): () => void {
    if (!this.localSubscribers.has(roomId)) this.localSubscribers.set(roomId, new Set());
    this.localSubscribers.get(roomId)!.add(onInvalidate);
    onConnectionChange('connected');
    return () => {
      this.localSubscribers.get(roomId)?.delete(onInvalidate);
    };
  }

  subscribeHostRoom({
    roomId,
    onInvalidate,
    onPresenceSync,
    onConnectionChange,
  }: {
    roomId: string;
    onInvalidate: () => void;
    onPresenceSync: (onlineParticipantIds: string[]) => void;
    onConnectionChange: (state: RealtimeChannelState) => void;
  }): () => void {
    if (!this.localSubscribers.has(roomId)) this.localSubscribers.set(roomId, new Set());
    this.localSubscribers.get(roomId)!.add(onInvalidate);
    onConnectionChange('connected');
    onPresenceSync([]);
    return () => {
      this.localSubscribers.get(roomId)?.delete(onInvalidate);
    };
  }
}
