import type {
  AdminDashboardStats,
  AdminUser,
  BuzzRequestResult,
  ConnectionStatus,
  CreateRoomInput,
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

export type RealtimeChannelState = 'connected' | 'reconnecting' | 'offline';

export interface BuzzrBackend {
  readonly mode: 'supabase' | 'local-coordinator' | 'local-sandbox';

  // Admin auth
  getAdminUser(): Promise<AdminUser | null>;
  signInAdmin(password: string): Promise<AdminUser>;
  signOutAdmin(): Promise<void>;
  onAdminAuthChange(callback: (user: AdminUser | null) => void): () => void;

  // Admin rooms & stats
  getAdminDashboardStats(): Promise<AdminDashboardStats>;
  listRooms(): Promise<Room[]>;
  createRoom(input: CreateRoomInput): Promise<Room>;
  updateRoomStatus(roomId: string, status: RoomStatus): Promise<Room>;
  deleteRoom(roomId: string): Promise<void>;

  // Host & Room management
  getHostRoomSnapshotById(roomId: string): Promise<HostRoomSnapshot>;
  getHostRoomSnapshotByCode(roomCode: string): Promise<HostRoomSnapshot>;
  openBuzzer(roomId: string): Promise<Round>;
  closeBuzzer(roomId: string): Promise<Round>;
  resetRound(roomId: string): Promise<Round>;
  nextRound(roomId: string): Promise<Round>;
  recordPriorityOutcome(roomId: string, outcome: MainQuizOutcome): Promise<Round>;
  disqualifyParticipant(roomId: string, participantId: string, disqualify: boolean): Promise<void>;

  // Test Mode & System Health
  resetTestMode(): Promise<Room>;
  runSystemHealthCheck(): Promise<HealthCheckReport>;

  // Participant & Public
  getSafePuzzleCatalog(): Promise<PuzzlePrompt[]>;
  getRoomPublicInfo(roomCode: string): Promise<{ found: boolean; room?: RoomPublicInfo }>;
  joinRoom(input: {
    roomCode: string;
    name: string;
    teamName: string;
    sessionSecret: string;
  }): Promise<{ participant: ParticipantSnapshot['participant']; room: RoomPublicInfo }>;
  getParticipantState(input: {
    roomCode: string;
    participantId: string;
    sessionSecret: string;
  }): Promise<ParticipantSnapshot>;
  setParticipantConnection(input: {
    participantId: string;
    sessionSecret: string;
    status: ConnectionStatus;
  }): Promise<void>;
  requestBuzz(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<BuzzRequestResult>;
  submitPuzzleAnswer(input: {
    attemptId: string;
    participantId: string;
    sessionSecret: string;
    answer: string;
  }): Promise<SubmitAnswerResult>;
  withdrawFromQueue(input: {
    participantId: string;
    sessionSecret: string;
  }): Promise<void>;

  // Realtime subscriptions
  subscribeParticipantRoom(params: {
    roomId: string;
    participantId: string;
    name: string;
    teamName: string;
    onInvalidate: () => void;
    onConnectionChange: (state: RealtimeChannelState) => void;
  }): () => void;

  subscribeHostRoom(params: {
    roomId: string;
    onInvalidate: () => void;
    onPresenceSync: (onlineParticipantIds: string[]) => void;
    onConnectionChange: (state: RealtimeChannelState) => void;
  }): () => void;
}
