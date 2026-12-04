-- BUZZR Schema Migration 001
-- Normalized PostgreSQL schema for BUZZR Event Buzzer & English Challenge Platform

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Profiles (Admin role enforcement)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, coalesce(new.email, ''), 'user')
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. Rooms
-- ---------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  room_code text not null unique check (room_code ~ '^[A-Z0-9-]{3,16}$'),
  description text,
  status text not null default 'draft' check (status in ('draft', 'open', 'paused', 'closed')),
  max_participants integer check (max_participants is null or max_participants between 1 and 500),
  puzzle_timer_seconds integer not null default 20 check (puzzle_timer_seconds between 5 and 120),
  english_points integer not null default 5 check (english_points between 0 and 100),
  is_test_room boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_code on public.rooms (room_code);
create index if not exists idx_rooms_status on public.rooms (status);
create index if not exists idx_rooms_is_test on public.rooms (is_test_room);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Participants
-- ---------------------------------------------------------------------------
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  team_name text not null check (char_length(trim(team_name)) between 1 and 60),
  session_token_hash text not null,
  connection_status text not null default 'online' check (connection_status in ('online', 'reconnecting', 'offline')),
  total_english_points integer not null default 0 check (total_english_points >= 0),
  is_disqualified boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create unique index if not exists idx_participants_room_identity
  on public.participants (room_id, lower(trim(name)), lower(trim(team_name)));

create unique index if not exists idx_participants_room_session
  on public.participants (room_id, session_token_hash);

create index if not exists idx_participants_room_points
  on public.participants (room_id, total_english_points desc, created_at asc);

-- ---------------------------------------------------------------------------
-- 4. Puzzles (Answer keys stay private; never exposed to anon)
-- ---------------------------------------------------------------------------
create table if not exists public.puzzles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  category text not null check (
    category in (
      'Rebus puzzles',
      'Wordplay',
      'English idioms',
      'Vocabulary',
      'Riddles',
      'Hidden words',
      'Tongue twisters',
      'Word associations',
      'Common English expressions',
      'Spelling challenges'
    )
  ),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  puzzle_content text not null,
  correct_answer text not null,
  accepted_answers text[] not null default '{}',
  explanation text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_puzzles_active_category on public.puzzles (is_active, category);

-- ---------------------------------------------------------------------------
-- 5. Rounds
-- ---------------------------------------------------------------------------
create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_number integer not null check (round_number >= 1),
  active_cycle integer not null default 1 check (active_cycle >= 1),
  status text not null default 'waiting' check (status in ('waiting', 'open', 'closed', 'completed')),
  opened_at timestamptz,
  closed_at timestamptz,
  current_priority_participant_id uuid references public.participants(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (room_id, round_number)
);

-- Guarantee at most one open round per room simultaneously
create unique index if not exists idx_rounds_one_open_per_room
  on public.rounds (room_id)
  where status = 'open';

create index if not exists idx_rounds_room_number on public.rounds (room_id, round_number desc);

-- ---------------------------------------------------------------------------
-- 6. Buzz Attempts
-- ---------------------------------------------------------------------------
create table if not exists public.buzz_attempts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  round_cycle integer not null default 1 check (round_cycle >= 1),
  participant_id uuid not null references public.participants(id) on delete cascade,
  puzzle_id uuid not null references public.puzzles(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'correct', 'incorrect', 'expired')),
  submitted_answer text,
  assigned_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  validated_at timestamptz,
  is_correct boolean,
  queue_position integer,
  unique (round_id, round_cycle, participant_id)
);

create index if not exists idx_buzz_attempts_round_status on public.buzz_attempts (round_id, round_cycle, status);
create index if not exists idx_buzz_attempts_participant on public.buzz_attempts (participant_id, assigned_at desc);

-- ---------------------------------------------------------------------------
-- 7. Eligible Queue
-- ---------------------------------------------------------------------------
create table if not exists public.eligible_queue (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  round_cycle integer not null default 1 check (round_cycle >= 1),
  participant_id uuid not null references public.participants(id) on delete cascade,
  buzz_attempt_id uuid not null references public.buzz_attempts(id) on delete cascade,
  queue_position integer not null check (queue_position >= 1),
  status text not null default 'waiting' check (
    status in ('active', 'waiting', 'incorrect', 'correct', 'skipped', 'withdrawn', 'disqualified')
  ),
  created_at timestamptz not null default now(),
  unique (round_id, round_cycle, participant_id),
  unique (round_id, round_cycle, queue_position),
  unique (buzz_attempt_id)
);

create index if not exists idx_eligible_queue_round_pos on public.eligible_queue (round_id, round_cycle, queue_position asc);

-- ---------------------------------------------------------------------------
-- 8. Round Results (Main quiz outcome recorded by host)
-- ---------------------------------------------------------------------------
create table if not exists public.round_results (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  team_name text not null,
  result text not null check (result in ('correct', 'incorrect', 'skipped')),
  created_at timestamptz not null default now()
);

create index if not exists idx_round_results_room on public.round_results (room_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 9. Score Events (Immutable audit trail; unique per buzz attempt)
-- ---------------------------------------------------------------------------
create table if not exists public.score_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  buzz_attempt_id uuid unique references public.buzz_attempts(id) on delete set null,
  points integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_score_events_room on public.score_events (room_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 10. Room Events (Audit trail for buzzer/round actions)
-- ---------------------------------------------------------------------------
create table if not exists public.room_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round_id uuid references public.rounds(id) on delete cascade,
  event_type text not null,
  participant_id uuid references public.participants(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_room_events_room on public.room_events (room_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 11. Room Live State (Minimal non-PII public projection for Realtime sync)
-- ---------------------------------------------------------------------------
create table if not exists public.room_live_state (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  room_status text not null,
  current_round_id uuid,
  current_round_number integer not null default 1,
  current_round_cycle integer not null default 1,
  current_round_status text not null default 'waiting',
  current_priority_participant_id uuid,
  queue_version integer not null default 0,
  updated_at timestamptz not null default now()
);
