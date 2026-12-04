import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminDashboardStats,
  AdminUser,
  BuzzRequestResult,
  ConnectionStatus,
  CreateRoomInput,
  HealthCheckItem,
  HealthCheckReport,
  HostRoomSnapshot,
  MainQuizOutcome,
  ParticipantSnapshot,
  PuzzlePrompt,
  Room,
  RoomPublicInfo,
  RoomStatus,
  Round,
  SubmitAnswerResult,
} from '../../types/buzzr';
import { ADMIN_PASSWORD } from '../adminAuth';
import { generateRoomCode, generateSessionSecret } from '../answerNormalization';
import { getBackendConfig } from './config';
import type { BuzzrBackend, RealtimeChannelState } from './interface';

const SUPABASE_ADMIN_SESSION_KEY = 'buzzr_supabase_admin_authenticated';

let cachedClient: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const cfg = getBackendConfig();
  if (!cfg.isSupabaseConfigured) {
    throw new Error('Supabase credentials are not configured.');
  }
  cachedClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
  return cachedClient;
}

export class SupabaseBackend implements BuzzrBackend {
  readonly mode = 'supabase' as const;
  private authListeners = new Set<(user: AdminUser | null) => void>();

  private get db(): SupabaseClient {
    return getSupabaseClient();
  }

  private isLocallyAuthenticated(): boolean {
    try {
      return window.localStorage.getItem(SUPABASE_ADMIN_SESSION_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private getAdminPasscode(): string {
    if (!this.isLocallyAuthenticated()) {
      throw new Error('UNAUTHORIZED: Administrator access is required.');
    }
    return ADMIN_PASSWORD;
  }

  async getAdminUser(): Promise<AdminUser | null> {
    if (!this.isLocallyAuthenticated()) return null;
    return { id: 'admin', email: 'Admin', role: 'admin' };
  }

  async signInAdmin(password: string): Promise<AdminUser> {
    if (password !== ADMIN_PASSWORD) {
      throw new Error('Incorrect password.');
    }
    try {
      window.localStorage.setItem(SUPABASE_ADMIN_SESSION_KEY, 'true');
    } catch {
      // ignore storage failure
    }
    const user: AdminUser = { id: 'admin', email: 'Admin', role: 'admin' };
    for (const cb of this.authListeners) cb(user);
    return user;
  }

  async signOutAdmin(): Promise<void> {
    try {
      window.localStorage.removeItem(SUPABASE_ADMIN_SESSION_KEY);
    } catch {
      // ignore
    }
    for (const cb of this.authListeners) cb(null);
  }

  onAdminAuthChange(callback: (user: AdminUser | null) => void): () => void {
    this.authListeners.add(callback);
    return () => {
      this.authListeners.delete(callback);
    };
  }

  async getAdminDashboardStats(): Promise<AdminDashboardStats> {
    const { data, error } = await this.db.rpc('admin_get_dashboard_stats_v2', {
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as AdminDashboardStats;
  }

  async listRooms(): Promise<Room[]> {
    const { data, error } = await this.db.rpc('admin_list_rooms_v2', {
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as Room[];
  }

  async createRoom(input: CreateRoomInput): Promise<Room> {
    const { data, error } = await this.db.rpc('admin_create_room_v2', {
      p_name: input.name,
      p_room_code: input.room_code,
      p_description: input.description ?? null,
      p_max_participants: input.max_participants ?? null,
      p_puzzle_timer_seconds: input.puzzle_timer_seconds,
      p_english_points: input.english_points,
      p_status: input.status,
      p_is_test_room: Boolean(input.is_test_room),
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Room;
  }

  async updateRoomStatus(roomId: string, status: RoomStatus): Promise<Room> {
    const { data, error } = await this.db.rpc('admin_update_room_status_v2', {
      p_room_id: roomId,
      p_status: status,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Room;
  }

  async deleteRoom(roomId: string): Promise<void> {
    const { error } = await this.db.rpc('admin_delete_room_v2', {
      p_room_id: roomId,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
  }

  async getHostRoomSnapshotById(roomId: string): Promise<HostRoomSnapshot> {
    const { data, error } = await this.db.rpc('admin_get_host_snapshot_v2', {
      p_passcode: this.getAdminPasscode(),
      p_room_id: roomId,
      p_room_code: null,
    });
    if (error) throw new Error(error.message);
    return data as HostRoomSnapshot;
  }

  async getHostRoomSnapshotByCode(roomCode: string): Promise<HostRoomSnapshot> {
    const { data, error } = await this.db.rpc('admin_get_host_snapshot_v2', {
      p_passcode: this.getAdminPasscode(),
      p_room_id: null,
      p_room_code: roomCode.trim().toUpperCase(),
    });
    if (error) throw new Error(error.message);
    return data as HostRoomSnapshot;
  }

  async openBuzzer(roomId: string): Promise<Round> {
    const { data, error } = await this.db.rpc('host_open_buzzer_v2', {
      p_room_id: roomId,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Round;
  }

  async closeBuzzer(roomId: string): Promise<Round> {
    const { data, error } = await this.db.rpc('host_close_buzzer_v2', {
      p_room_id: roomId,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Round;
  }

  async resetRound(roomId: string): Promise<Round> {
    const { data, error } = await this.db.rpc('host_reset_round_v2', {
      p_room_id: roomId,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Round;
  }

  async nextRound(roomId: string): Promise<Round> {
    const { data, error } = await this.db.rpc('host_next_round_v2', {
      p_room_id: roomId,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Round;
  }

  async recordPriorityOutcome(roomId: string, outcome: MainQuizOutcome): Promise<Round> {
    const { data, error } = await this.db.rpc('host_record_priority_outcome_v2', {
      p_room_id: roomId,
      p_outcome: outcome,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Round;
  }

  async disqualifyParticipant(
    roomId: string,
    participantId: string,
    disqualify: boolean,
  ): Promise<void> {
    const { error } = await this.db.rpc('host_disqualify_participant_v2', {
      p_room_id: roomId,
      p_participant_id: participantId,
      p_disqualify: disqualify,
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
  }

  async resetTestMode(): Promise<Room> {
    const { data, error } = await this.db.rpc('admin_reset_test_mode_v2', {
      p_passcode: this.getAdminPasscode(),
    });
    if (error) throw new Error(error.message);
    return data as Room;
  }

  async runSystemHealthCheck(): Promise<HealthCheckReport> {
    const items: HealthCheckItem[] = [];
    let probeRoom: Room | null = null;

    // 1. Database connectivity
    const dbStart = performance.now();
    try {
      const catalog = await this.getSafePuzzleCatalog();
      items.push({
        key: 'database',
        label: 'Database connectivity',
        status: catalog.length >= 100 ? 'pass' : 'fail',
        detail: `${catalog.length} active safe puzzles fetched from PostgreSQL.`,
        latencyMs: Math.round(performance.now() - dbStart),
      });
    } catch (err) {
      items.push({
        key: 'database',
        label: 'Database connectivity',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'Database ping failed.',
      });
    }

    // 2. Authentication status
    const authStart = performance.now();
    const admin = await this.getAdminUser();
    items.push({
      key: 'auth',
      label: 'Authentication status',
      status: admin ? 'pass' : 'fail',
      detail: admin ? 'Authenticated as Admin.' : 'Not signed in as an administrator.',
      latencyMs: Math.round(performance.now() - authStart),
    });

    // 3. Realtime connectivity
    const rtStart = performance.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Realtime subscription timed out.')), 5000);
        const channel = this.db.channel(`health-${Date.now()}`);
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(timeout);
            void this.db.removeChannel(channel);
            resolve();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(timeout);
            void this.db.removeChannel(channel);
            reject(new Error(`Realtime channel state: ${status}`));
          }
        });
      });
      items.push({
        key: 'realtime',
        label: 'Realtime connectivity',
        status: 'pass',
        detail: 'WebSocket channel subscribed cleanly.',
        latencyMs: Math.round(performance.now() - rtStart),
      });
    } catch (err) {
      items.push({
        key: 'realtime',
        label: 'Realtime connectivity',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'Realtime check failed.',
      });
    }

    if (!admin) {
      for (const [key, label] of [
        ['room_access', 'Room access'],
        ['participant_registration', 'Participant registration'],
        ['buzzer_submission', 'Buzzer submission'],
        ['host_queue_sync', 'Host queue synchronization'],
      ] as const) {
        items.push({
          key,
          label,
          status: 'skipped',
          detail: 'Requires admin session.',
        });
      }
      return {
        checkedAt: new Date().toISOString(),
        overallOk: false,
        items,
      };
    }

    try {
      const code = `HL${generateRoomCode(4)}`;
      const roomStart = performance.now();
      probeRoom = await this.createRoom({
        name: 'Diagnostic Probe Room',
        room_code: code,
        description: 'Automated pre-event health verification room.',
        puzzle_timer_seconds: 20,
        english_points: 5,
        status: 'open',
        is_test_room: true,
      });
      await this.openBuzzer(probeRoom.id);
      const roomInfo = await this.getRoomPublicInfo(probeRoom.room_code);
      items.push({
        key: 'room_access',
        label: 'Room access',
        status: roomInfo.found ? 'pass' : 'fail',
        detail: `Isolated probe room ${probeRoom.room_code} created and opened.`,
        latencyMs: Math.round(performance.now() - roomStart),
      });

      const joinStart = performance.now();
      const secret = generateSessionSecret();
      const joined = await this.joinRoom({
        roomCode: probeRoom.room_code,
        name: 'Health Probe',
        teamName: 'Diagnostics',
        sessionSecret: secret,
      });
      items.push({
        key: 'participant_registration',
        label: 'Participant registration',
        status: joined.participant.id ? 'pass' : 'fail',
        detail: 'Probe participant registered with hashed session token.',
        latencyMs: Math.round(performance.now() - joinStart),
      });

      const buzzStart = performance.now();
      const buzz = await this.requestBuzz({
        participantId: joined.participant.id,
        sessionSecret: secret,
      });
      const submit = await this.submitPuzzleAnswer({
        attemptId: buzz.attempt.id,
        participantId: joined.participant.id,
        sessionSecret: secret,
        answer: '__diagnostic_probe_check__',
      });
      items.push({
        key: 'buzzer_submission',
        label: 'Buzzer submission',
        status: buzz.attempt.puzzle.puzzle_content && submit.status === 'incorrect' ? 'pass' : 'fail',
        detail: `Puzzle assigned (${buzz.attempt.puzzle.category}) and validated server-side.`,
        latencyMs: Math.round(performance.now() - buzzStart),
      });

      const hostStart = performance.now();
      const snapshot = await this.getHostRoomSnapshotById(probeRoom.id);
      items.push({
        key: 'host_queue_sync',
        label: 'Host queue synchronization',
        status: snapshot.stats.buzz_attempts === 1 ? 'pass' : 'fail',
        detail: 'Host snapshot reflects participant and attempt counts accurately.',
        latencyMs: Math.round(performance.now() - hostStart),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Check failed.';
      for (const [key, label] of [
        ['room_access', 'Room access'],
        ['participant_registration', 'Participant registration'],
        ['buzzer_submission', 'Buzzer submission'],
        ['host_queue_sync', 'Host queue synchronization'],
      ] as const) {
        if (!items.some((i) => i.key === key)) {
          items.push({ key, label, status: 'fail', detail: msg });
        }
      }
    } finally {
      if (probeRoom) {
        try {
          await this.deleteRoom(probeRoom.id);
        } catch {
          // Best-effort cleanup
        }
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      overallOk: items.every((i) => i.status === 'pass'),
      items,
    };
  }

  async getSafePuzzleCatalog(): Promise<PuzzlePrompt[]> {
    const { data, error } = await this.db.rpc('get_safe_puzzle_catalog');
    if (error) throw new Error(error.message);
    return (data ?? []) as PuzzlePrompt[];
  }

  async getRoomPublicInfo(roomCode: string): Promise<{ found: boolean; room?: RoomPublicInfo }> {
    const { data, error } = await this.db.rpc('get_room_public_info', {
      p_room_code: roomCode,
    });
    if (error) throw new Error(error.message);
    return data as { found: boolean; room?: RoomPublicInfo };
  }

  async joinRoom(input: {
    roomCode: string;
    name: string;
    teamName: string;
    sessionSecret: string;
  }): Promise<{ participant: ParticipantSnapshot['participant']; room: RoomPublicInfo }> {
    const { data, error } = await this.db.rpc('join_room', {
      p_room_code: input.roomCode,
      p_name: input.name,
      p_team_name: input.teamName,
      p_session_secret: input.sessionSecret,
    });
    if (error) throw new Error(error.message);
    return data as { participant: ParticipantSnapshot['participant']; room: RoomPublicInfo };
  }

  async getParticipantState(input: {
    roomCode: string;
    participantId: string;
    sessionSecret: string;
  }): Promise<ParticipantSnapshot> {
    const { data, error } = await this.db.rpc('get_participant_state', {
      p_room_code: input.roomCode,
      p_participant_id: input.participantId,
      p_session_secret: input.sessionSecret,
    });
    if (error) throw new Error(error.message);
    return data as ParticipantSnapshot;
  }

  async setParticipantConnection(input: {
    participantId: string;
    sessionSecret: string;
    status: ConnectionStatus;
  }): Promise<void> {
    const { error } = await this.db.rpc('set_participant_connection', {
      p_participant_id: input.participantId,
      p_session_secret: input.sessionSecret,
      p_status: input.status,
    });
    if (error) throw new Error(error.message);
  }

  async requestBuzz(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<BuzzRequestResult> {
    const { data, error } = await this.db.rpc('request_buzz', {
      p_participant_id: input.participantId,
      p_session_secret: input.sessionSecret,
    });
    if (error) throw new Error(error.message);
    return data as BuzzRequestResult;
  }

  async submitPuzzleAnswer(input: {
    attemptId: string;
    participantId: string;
    sessionSecret: string;
    answer: string;
  }): Promise<SubmitAnswerResult> {
    const { data, error } = await this.db.rpc('submit_puzzle_answer', {
      p_attempt_id: input.attemptId,
      p_participant_id: input.participantId,
      p_session_secret: input.sessionSecret,
      p_answer: input.answer,
    });
    if (error) throw new Error(error.message);
    return data as SubmitAnswerResult;
  }

  async withdrawFromQueue(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<void> {
    const { error } = await this.db.rpc('withdraw_from_queue', {
      p_participant_id: input.participantId,
      p_session_secret: input.sessionSecret,
    });
    if (error) throw new Error(error.message);
  }

  subscribeParticipantRoom({
    roomId,
    participantId,
    name,
    teamName,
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
    const stateChannel = this.db
      .channel(`room-live-${roomId}-${participantId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'room_live_state',
          filter: `room_id=eq.${roomId}`,
        },
        () => onInvalidate(),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          onConnectionChange('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onConnectionChange('reconnecting');
        } else if (status === 'CLOSED') {
          onConnectionChange('offline');
        }
      });

    const presenceChannel = this.db
      .channel(`room-presence-${roomId}`, {
        config: { presence: { key: participantId } },
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            participant_id: participantId,
            name,
            team_name: teamName,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      void this.db.removeChannel(stateChannel);
      void this.db.removeChannel(presenceChannel);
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
    const hostChannel = this.db
      .channel(`host-room-${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_live_state', filter: `room_id=eq.${roomId}` },
        () => onInvalidate(),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          onConnectionChange('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onConnectionChange('reconnecting');
        } else if (status === 'CLOSED') {
          onConnectionChange('offline');
        }
      });

    const presenceChannel = this.db
      .channel(`room-presence-${roomId}`)
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        const onlineIds = Object.keys(state);
        onPresenceSync(onlineIds);
      })
      .subscribe();

    return () => {
      void this.db.removeChannel(hostChannel);
      void this.db.removeChannel(presenceChannel);
    };
  }
}
