export type BackendMode = 'supabase' | 'local-coordinator' | 'local-sandbox';

export type RoomStatus = 'draft' | 'open' | 'paused' | 'closed';
export type RoundStatus = 'waiting' | 'open' | 'closed' | 'completed';
export type ConnectionStatus = 'online' | 'reconnecting' | 'offline';
export type BuzzAttemptStatus = 'pending' | 'correct' | 'incorrect' | 'expired';
export type QueueEntryStatus =
  | 'active'
  | 'waiting'
  | 'incorrect'
  | 'correct'
  | 'skipped'
  | 'withdrawn'
  | 'disqualified';
export type MainQuizOutcome = 'correct' | 'incorrect' | 'skipped';

export type PuzzleCategory =
  | 'Rebus puzzles'
  | 'Wordplay'
  | 'English idioms'
  | 'Vocabulary'
  | 'Riddles'
  | 'Hidden words'
  | 'Tongue twisters'
  | 'Word associations'
  | 'Common English expressions'
  | 'Spelling challenges';

export type PuzzleDifficulty = 'Easy' | 'Medium' | 'Hard';

export interface AdminUser {
  id: string;
  email: string;
  role: 'admin';
}

export interface Room {
  id: string;
  name: string;
  room_code: string;
  description: string | null;
  status: RoomStatus;
  max_participants: number | null;
  puzzle_timer_seconds: number;
  english_points: number;
  is_test_room: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoomPublicInfo {
  id: string;
  name: string;
  room_code: string;
  status: RoomStatus;
  max_participants: number | null;
  puzzle_timer_seconds: number;
  english_points: number;
  is_test_room: boolean;
  participant_count?: number;
}

export interface Participant {
  id: string;
  room_id: string;
  name: string;
  team_name: string;
  connection_status: ConnectionStatus;
  total_english_points: number;
  is_disqualified: boolean;
  created_at?: string;
  last_seen_at?: string;
}

export interface PuzzlePrompt {
  id: string;
  category: PuzzleCategory;
  difficulty: PuzzleDifficulty;
  puzzle_content: string;
}

export interface Round {
  id: string;
  room_id?: string;
  round_number: number;
  active_cycle: number;
  status: RoundStatus;
  opened_at: string | null;
  closed_at: string | null;
  current_priority_participant_id: string | null;
  created_at?: string;
}

export interface BuzzAttemptView {
  id: string;
  status: BuzzAttemptStatus;
  assigned_at: string;
  deadline_at: string;
  submitted_at: string | null;
  is_correct: boolean | null;
  queue_position: number | null;
  explanation: string | null;
  puzzle: PuzzlePrompt;
}

export interface EligibleQueueDisplayItem {
  queue_position: number;
  participant_id: string;
  name: string;
  team_name: string;
  status: QueueEntryStatus;
  created_at?: string;
}

export interface ParticipantSnapshot {
  server_now: string;
  room: RoomPublicInfo;
  participant: Participant;
  round: Round | null;
  attempt: BuzzAttemptView | null;
  my_queue: {
    queue_position: number;
    status: QueueEntryStatus;
  } | null;
  active_queue: EligibleQueueDisplayItem[];
}

export interface BuzzRequestResult {
  server_now: string;
  already_existed: boolean;
  attempt: BuzzAttemptView;
}

export interface SubmitAnswerResult {
  already_submitted: boolean;
  status: BuzzAttemptStatus;
  is_correct: boolean;
  queue_position: number | null;
  points_awarded: number;
  total_english_points: number;
  explanation: string | null;
  message: string;
}

export interface RoundResultRecord {
  id: string;
  room_id: string;
  round_id: string;
  round_number?: number;
  participant_id: string;
  participant_name?: string;
  team_name: string;
  result: MainQuizOutcome;
  created_at: string;
}

export interface ScoreEventRecord {
  id: string;
  room_id: string;
  participant_id: string;
  round_id: string;
  points: number;
  reason: string;
  created_at: string;
}

export interface RoomEventRecord {
  id: string;
  room_id: string;
  round_id: string | null;
  event_type: string;
  participant_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface HostAttemptSummary {
  id: string;
  participant_id: string;
  participant_name: string;
  team_name: string;
  status: BuzzAttemptStatus;
  assigned_at: string;
  deadline_at: string;
  submitted_at: string | null;
  queue_position: number | null;
}

export interface HostRoomSnapshot {
  room: Room;
  current_round: Round | null;
  rounds: Round[];
  participants: Participant[];
  active_queue: EligibleQueueDisplayItem[];
  round_attempts: HostAttemptSummary[];
  round_results: RoundResultRecord[];
  score_events: ScoreEventRecord[];
  room_events: RoomEventRecord[];
  stats: {
    total_participants: number;
    buzz_attempts: number;
    correct_challenges: number;
    incorrect_challenges: number;
    pending_attempts: number;
    eligible_participants: number;
  };
}

export interface AdminDashboardStats {
  total_rooms: number;
  active_rooms: number;
  total_participants: number;
  total_completed_rounds: number;
  total_english_points_awarded: number;
  test_rooms_count: number;
}

export interface CreateRoomInput {
  name: string;
  room_code: string;
  description?: string;
  max_participants?: number | null;
  puzzle_timer_seconds: number;
  english_points: number;
  status: RoomStatus;
  is_test_room?: boolean;
}

export interface HealthCheckItem {
  key:
    | 'database'
    | 'realtime'
    | 'auth'
    | 'room_access'
    | 'participant_registration'
    | 'buzzer_submission'
    | 'host_queue_sync';
  label: string;
  status: 'pass' | 'fail' | 'skipped';
  detail: string;
  latencyMs?: number;
}

export interface HealthCheckReport {
  checkedAt: string;
  overallOk: boolean;
  items: HealthCheckItem[];
}

export interface StoredParticipantSession {
  roomCode: string;
  roomId: string;
  participantId: string;
  sessionSecret: string;
  name: string;
  teamName: string;
}
