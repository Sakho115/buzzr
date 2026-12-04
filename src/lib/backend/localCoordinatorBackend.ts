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
import { generateRoomCode, generateSessionSecret } from '../answerNormalization';
import { getBackendConfig } from './config';
import type { BuzzrBackend, RealtimeChannelState } from './interface';

const TOKEN_STORAGE_KEY = 'buzzr_local_admin_token';

export class LocalCoordinatorBackend implements BuzzrBackend {
  readonly mode = 'local-coordinator' as const;
  private authListeners = new Set<(user: AdminUser | null) => void>();

  private get baseUrl(): string {
    return getBackendConfig().localCoordinatorUrl;
  }

  private getToken(): string | null {
    try {
      return window.localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  private setToken(token: string | null): void {
    try {
      if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage failure
    }
  }

  private async request<T>(path: string, options: RequestInit = {}, auth = false): Promise<T> {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (auth) {
      const token = this.getToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data as T;
  }

  async getAdminUser(): Promise<AdminUser | null> {
    const token = this.getToken();
    if (!token) return null;
    try {
      const res = await this.request<{ user: AdminUser }>('/api/auth/me', { method: 'GET' }, true);
      return res.user;
    } catch {
      this.setToken(null);
      return null;
    }
  }

  async signInAdmin(password: string): Promise<AdminUser> {
    const res = await this.request<{ user: AdminUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    this.setToken(res.token);
    for (const cb of this.authListeners) cb(res.user);
    return res.user;
  }

  async signOutAdmin(): Promise<void> {
    this.setToken(null);
    for (const cb of this.authListeners) cb(null);
  }

  onAdminAuthChange(callback: (user: AdminUser | null) => void): () => void {
    this.authListeners.add(callback);
    return () => {
      this.authListeners.delete(callback);
    };
  }

  getAdminDashboardStats(): Promise<AdminDashboardStats> {
    return this.request<AdminDashboardStats>('/api/admin/stats', { method: 'GET' }, true);
  }

  listRooms(): Promise<Room[]> {
    return this.request<Room[]>('/api/admin/rooms', { method: 'GET' }, true);
  }

  createRoom(input: CreateRoomInput): Promise<Room> {
    return this.request<Room>(
      '/api/admin/rooms',
      { method: 'POST', body: JSON.stringify(input) },
      true,
    );
  }

  updateRoomStatus(roomId: string, status: RoomStatus): Promise<Room> {
    return this.request<Room>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      true,
    );
  }

  async deleteRoom(roomId: string): Promise<void> {
    await this.request(`/api/admin/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' }, true);
  }

  getHostRoomSnapshotById(roomId: string): Promise<HostRoomSnapshot> {
    return this.request<HostRoomSnapshot>(
      `/api/host/rooms/id/${encodeURIComponent(roomId)}`,
      { method: 'GET' },
      true,
    );
  }

  getHostRoomSnapshotByCode(roomCode: string): Promise<HostRoomSnapshot> {
    return this.request<HostRoomSnapshot>(
      `/api/host/rooms/code/${encodeURIComponent(roomCode)}`,
      { method: 'GET' },
      true,
    );
  }

  openBuzzer(roomId: string): Promise<Round> {
    return this.request<Round>(
      `/api/host/rooms/${encodeURIComponent(roomId)}/open-buzzer`,
      { method: 'POST' },
      true,
    );
  }

  closeBuzzer(roomId: string): Promise<Round> {
    return this.request<Round>(
      `/api/host/rooms/${encodeURIComponent(roomId)}/close-buzzer`,
      { method: 'POST' },
      true,
    );
  }

  resetRound(roomId: string): Promise<Round> {
    return this.request<Round>(
      `/api/host/rooms/${encodeURIComponent(roomId)}/reset-round`,
      { method: 'POST' },
      true,
    );
  }

  nextRound(roomId: string): Promise<Round> {
    return this.request<Round>(
      `/api/host/rooms/${encodeURIComponent(roomId)}/next-round`,
      { method: 'POST' },
      true,
    );
  }

  recordPriorityOutcome(roomId: string, outcome: MainQuizOutcome): Promise<Round> {
    return this.request<Round>(
      `/api/host/rooms/${encodeURIComponent(roomId)}/record-outcome`,
      { method: 'POST', body: JSON.stringify({ outcome }) },
      true,
    );
  }

  async disqualifyParticipant(
    roomId: string,
    participantId: string,
    disqualify: boolean,
  ): Promise<void> {
    await this.request(
      `/api/host/rooms/${encodeURIComponent(roomId)}/disqualify`,
      { method: 'POST', body: JSON.stringify({ participantId, disqualify }) },
      true,
    );
  }

  resetTestMode(): Promise<Room> {
    return this.request<Room>('/api/admin/test-mode/reset', { method: 'POST' }, true);
  }

  async runSystemHealthCheck(): Promise<HealthCheckReport> {
    const items: HealthCheckItem[] = [];
    let probeRoom: Room | null = null;

    const dbStart = performance.now();
    try {
      const catalog = await this.getSafePuzzleCatalog();
      items.push({
        key: 'database',
        label: 'Database connectivity',
        status: catalog.length >= 100 ? 'pass' : 'fail',
        detail: `Local coordinator serving ${catalog.length} active safe puzzles.`,
        latencyMs: Math.round(performance.now() - dbStart),
      });
    } catch (err) {
      items.push({
        key: 'database',
        label: 'Database connectivity',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'Coordinator unreachable.',
      });
    }

    const authStart = performance.now();
    const admin = await this.getAdminUser();
    items.push({
      key: 'auth',
      label: 'Authentication status',
      status: admin ? 'pass' : 'fail',
      detail: admin ? `Authenticated admin (${admin.email}).` : 'Not signed in.',
      latencyMs: Math.round(performance.now() - authStart),
    });

    const rtStart = performance.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const es = new EventSource(`${this.baseUrl}/api/events/room/__health__?role=health`);
        const t = setTimeout(() => {
          es.close();
          reject(new Error('SSE stream timed out.'));
        }, 4000);
        es.addEventListener('connected', () => {
          clearTimeout(t);
          es.close();
          resolve();
        });
        es.onerror = () => {
          clearTimeout(t);
          es.close();
          reject(new Error('SSE connection failed.'));
        };
      });
      items.push({
        key: 'realtime',
        label: 'Realtime connectivity',
        status: 'pass',
        detail: 'Server-Sent Events stream connected cleanly.',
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
        items.push({ key, label, status: 'skipped', detail: 'Requires admin session.' });
      }
      return { checkedAt: new Date().toISOString(), overallOk: false, items };
    }

    try {
      const code = `HL${generateRoomCode(4)}`;
      const roomStart = performance.now();
      probeRoom = await this.createRoom({
        name: 'Diagnostic Probe Room',
        room_code: code,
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
        detail: 'Probe participant registered cleanly.',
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
      const snap = await this.getHostRoomSnapshotById(probeRoom.id);
      items.push({
        key: 'host_queue_sync',
        label: 'Host queue synchronization',
        status: snap.stats.buzz_attempts === 1 ? 'pass' : 'fail',
        detail: 'Host snapshot reflects participant and attempt state accurately.',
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
          // ignore
        }
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      overallOk: items.every((i) => i.status === 'pass'),
      items,
    };
  }

  getSafePuzzleCatalog(): Promise<PuzzlePrompt[]> {
    return this.request<PuzzlePrompt[]>('/api/public/puzzles', { method: 'GET' });
  }

  getRoomPublicInfo(roomCode: string): Promise<{ found: boolean; room?: RoomPublicInfo }> {
    return this.request<{ found: boolean; room?: RoomPublicInfo }>(
      `/api/public/rooms/${encodeURIComponent(roomCode)}`,
      { method: 'GET' },
    );
  }

  joinRoom(input: {
    roomCode: string;
    name: string;
    teamName: string;
    sessionSecret: string;
  }): Promise<{ participant: ParticipantSnapshot['participant']; room: RoomPublicInfo }> {
    return this.request('/api/participant/join', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getParticipantState(input: {
    roomCode: string;
    participantId: string;
    sessionSecret: string;
  }): Promise<ParticipantSnapshot> {
    return this.request('/api/participant/state', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async setParticipantConnection(input: {
    participantId: string;
    sessionSecret: string;
    status: ConnectionStatus;
  }): Promise<void> {
    await this.request('/api/participant/connection', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  requestBuzz(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<BuzzRequestResult> {
    return this.request('/api/participant/buzz', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  submitPuzzleAnswer(input: {
    attemptId: string;
    participantId: string;
    sessionSecret: string;
    answer: string;
  }): Promise<SubmitAnswerResult> {
    return this.request('/api/participant/submit', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async withdrawFromQueue(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<void> {
    await this.request('/api/participant/withdraw', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  subscribeParticipantRoom({
    roomId,
    participantId,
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
    const url = `${this.baseUrl}/api/events/room/${encodeURIComponent(roomId)}?role=participant&participantId=${encodeURIComponent(participantId)}`;
    const es = new EventSource(url);

    es.addEventListener('connected', () => {
      onConnectionChange('connected');
      onInvalidate();
    });
    es.addEventListener('invalidate', () => {
      onInvalidate();
    });
    es.onerror = () => {
      onConnectionChange(es.readyState === EventSource.CLOSED ? 'offline' : 'reconnecting');
    };

    return () => es.close();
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
    const url = `${this.baseUrl}/api/events/room/${encodeURIComponent(roomId)}?role=host`;
    const es = new EventSource(url);

    es.addEventListener('connected', () => {
      onConnectionChange('connected');
      onInvalidate();
    });
    es.addEventListener('invalidate', () => {
      onInvalidate();
    });
    es.addEventListener('presence', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { onlineParticipantIds?: string[] };
        if (parsed.onlineParticipantIds) {
          onPresenceSync(parsed.onlineParticipantIds);
        }
      } catch {
        // ignore
      }
    });
    es.onerror = () => {
      onConnectionChange(es.readyState === EventSource.CLOSED ? 'offline' : 'reconnecting');
    };

    return () => es.close();
  }
}
