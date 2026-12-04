-- BUZZR Migration 002: Row Level Security, Atomic RPC Functions, and Realtime Publication

-- ---------------------------------------------------------------------------
-- 1. Helper Functions
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

create or replace function public.normalize_answer(p_text text)
returns text
language sql
immutable
as $$
  select trim(
    regexp_replace(
      regexp_replace(
        regexp_replace(lower(coalesce(p_text, '')), '[-_]+', ' ', 'g'),
        '[^a-z0-9\s]', '', 'g'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

create or replace function public.hash_session_secret(p_secret text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex');
$$;

create or replace function public.sync_room_live_state(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_round record;
begin
  select id, status into v_room from public.rooms where id = p_room_id;
  if not found then
    return;
  end if;

  select id, round_number, active_cycle, status, current_priority_participant_id
  into v_round
  from public.rounds
  where room_id = p_room_id
  order by round_number desc
  limit 1;

  insert into public.room_live_state (
    room_id,
    room_status,
    current_round_id,
    current_round_number,
    current_round_cycle,
    current_round_status,
    current_priority_participant_id,
    queue_version,
    updated_at
  )
  values (
    v_room.id,
    v_room.status,
    v_round.id,
    coalesce(v_round.round_number, 1),
    coalesce(v_round.active_cycle, 1),
    coalesce(v_round.status, 'waiting'),
    v_round.current_priority_participant_id,
    1,
    now()
  )
  on conflict (room_id) do update
    set room_status = excluded.room_status,
        current_round_id = excluded.current_round_id,
        current_round_number = excluded.current_round_number,
        current_round_cycle = excluded.current_round_cycle,
        current_round_status = excluded.current_round_status,
        current_priority_participant_id = excluded.current_priority_participant_id,
        queue_version = public.room_live_state.queue_version + 1,
        updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Enable Row Level Security (Strict Isolation)
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.participants enable row level security;
alter table public.puzzles enable row level security;
alter table public.rounds enable row level security;
alter table public.buzz_attempts enable row level security;
alter table public.eligible_queue enable row level security;
alter table public.round_results enable row level security;
alter table public.score_events enable row level security;
alter table public.room_events enable row level security;
alter table public.room_live_state enable row level security;

-- Profiles: users can read only their own profile; role updates require DB admin/SQL.
drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

-- Admin-only full access policies for core tables.
-- Participants NEVER get direct SELECT/INSERT/UPDATE/DELETE on these tables;
-- they interact exclusively via session-verified SECURITY DEFINER RPCs.

drop policy if exists "rooms_admin_all" on public.rooms;
create policy "rooms_admin_all"
  on public.rooms for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "participants_admin_all" on public.participants;
create policy "participants_admin_all"
  on public.participants for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "puzzles_admin_all" on public.puzzles;
create policy "puzzles_admin_all"
  on public.puzzles for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "rounds_admin_all" on public.rounds;
create policy "rounds_admin_all"
  on public.rounds for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "buzz_attempts_admin_all" on public.buzz_attempts;
create policy "buzz_attempts_admin_all"
  on public.buzz_attempts for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "eligible_queue_admin_all" on public.eligible_queue;
create policy "eligible_queue_admin_all"
  on public.eligible_queue for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "round_results_admin_all" on public.round_results;
create policy "round_results_admin_all"
  on public.round_results for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "score_events_admin_all" on public.score_events;
create policy "score_events_admin_all"
  on public.score_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "room_events_admin_all" on public.room_events;
create policy "room_events_admin_all"
  on public.room_events for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Non-PII minimal live state projection for Realtime subscriptions
drop policy if exists "room_live_state_read_all" on public.room_live_state;
create policy "room_live_state_read_all"
  on public.room_live_state for select
  to anon, authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 3. Public & Participant RPCs (Session-Verified & Atomic)
-- ---------------------------------------------------------------------------

-- Safe puzzle catalog for offline/slow-venue preloading (NEVER includes answers/explanations)
create or replace function public.get_safe_puzzle_catalog()
returns table (
  id uuid,
  category text,
  difficulty text,
  puzzle_content text
)
language sql
stable
security definer
set search_path = public
as $$
  select id, category, difficulty, puzzle_content
  from public.puzzles
  where is_active = true
  order by code asc;
$$;

-- Safe room lookup by room_code (no participant names or private data leaked)
create or replace function public.get_room_public_info(p_room_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_room_code, '')));
  v_room record;
  v_count int;
begin
  select id, name, room_code, status, max_participants, puzzle_timer_seconds, english_points, is_test_room
  into v_room
  from public.rooms
  where room_code = v_code;

  if not found then
    return jsonb_build_object('found', false);
  end if;

  select count(*) into v_count from public.participants where room_id = v_room.id;

  return jsonb_build_object(
    'found', true,
    'room', jsonb_build_object(
      'id', v_room.id,
      'name', v_room.name,
      'room_code', v_room.room_code,
      'status', v_room.status,
      'max_participants', v_room.max_participants,
      'puzzle_timer_seconds', v_room.puzzle_timer_seconds,
      'english_points', v_room.english_points,
      'is_test_room', v_room.is_test_room,
      'participant_count', v_count
    )
  );
end;
$$;

-- Join a room (validates room openness, duplicate registration, capacity, and hashes session secret)
create or replace function public.join_room(
  p_room_code text,
  p_name text,
  p_team_name text,
  p_session_secret text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(trim(coalesce(p_room_code, '')));
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_team text := trim(regexp_replace(coalesce(p_team_name, ''), '\s+', ' ', 'g'));
  v_secret text := trim(coalesce(p_session_secret, ''));
  v_hash text;
  v_room record;
  v_existing record;
  v_count int;
  v_participant record;
begin
  if char_length(v_code) < 3 then
    raise exception 'INVALID_ROOM_CODE: Enter a valid room code.';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'INVALID_NAME: Participant name must be between 1 and 60 characters.';
  end if;
  if char_length(v_team) < 1 or char_length(v_team) > 60 then
    raise exception 'INVALID_TEAM: Team name must be between 1 and 60 characters.';
  end if;
  if char_length(v_secret) < 16 then
    raise exception 'INVALID_SESSION: Client session secret is invalid.';
  end if;

  select * into v_room from public.rooms where room_code = v_code for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND: No event room matches code "%".', v_code;
  end if;

  v_hash := public.hash_session_secret(v_secret);

  -- Allow seamless session restoration if same secret rejoins an open or paused room
  select * into v_existing
  from public.participants
  where room_id = v_room.id
    and session_token_hash = v_hash;

  if found then
    if v_room.status = 'closed' then
      raise exception 'ROOM_CLOSED: This event room has closed.';
    end if;

    update public.participants
    set connection_status = 'online',
        last_seen_at = now()
    where id = v_existing.id
    returning * into v_participant;

    return jsonb_build_object(
      'participant', jsonb_build_object(
        'id', v_participant.id,
        'room_id', v_participant.room_id,
        'name', v_participant.name,
        'team_name', v_participant.team_name,
        'connection_status', v_participant.connection_status,
        'total_english_points', v_participant.total_english_points,
        'is_disqualified', v_participant.is_disqualified
      ),
      'room', jsonb_build_object(
        'id', v_room.id,
        'name', v_room.name,
        'room_code', v_room.room_code,
        'status', v_room.status,
        'puzzle_timer_seconds', v_room.puzzle_timer_seconds,
        'english_points', v_room.english_points,
        'is_test_room', v_room.is_test_room
      )
    );
  end if;

  if v_room.status <> 'open' then
    if v_room.status = 'closed' then
      raise exception 'ROOM_CLOSED: Room "%" is closed and no longer accepting participants.', v_code;
    elsif v_room.status = 'paused' then
      raise exception 'ROOM_PAUSED: Room "%" is currently paused.', v_code;
    else
      raise exception 'ROOM_NOT_OPEN: Room "%" is not open yet. Wait for the organizer to open it.', v_code;
    end if;
  end if;

  -- Prevent duplicate participant + team registration in the same room
  if exists (
    select 1
    from public.participants
    where room_id = v_room.id
      and lower(trim(name)) = lower(v_name)
      and lower(trim(team_name)) = lower(v_team)
  ) then
    raise exception 'DUPLICATE_PARTICIPANT: "%" on team "%" is already registered in this room.', v_name, v_team;
  end if;

  if v_room.max_participants is not null then
    select count(*) into v_count from public.participants where room_id = v_room.id;
    if v_count >= v_room.max_participants then
      raise exception 'ROOM_FULL: This room has reached its maximum participant capacity (%).', v_room.max_participants;
    end if;
  end if;

  insert into public.participants (room_id, name, team_name, session_token_hash, connection_status)
  values (v_room.id, v_name, v_team, v_hash, 'online')
  returning * into v_participant;

  insert into public.room_events (room_id, event_type, participant_id, metadata)
  values (
    v_room.id,
    'participant_joined',
    v_participant.id,
    jsonb_build_object('name', v_participant.name, 'team_name', v_participant.team_name)
  );

  perform public.sync_room_live_state(v_room.id);

  return jsonb_build_object(
    'participant', jsonb_build_object(
      'id', v_participant.id,
      'room_id', v_participant.room_id,
      'name', v_participant.name,
      'team_name', v_participant.team_name,
      'connection_status', v_participant.connection_status,
      'total_english_points', v_participant.total_english_points,
      'is_disqualified', v_participant.is_disqualified
    ),
    'room', jsonb_build_object(
      'id', v_room.id,
      'name', v_room.name,
      'room_code', v_room.room_code,
      'status', v_room.status,
      'puzzle_timer_seconds', v_room.puzzle_timer_seconds,
      'english_points', v_room.english_points,
      'is_test_room', v_room.is_test_room
    )
  );
end;
$$;

-- Fetch verified participant room state (never reveals answer keys or other rooms' data)
create or replace function public.get_participant_state(
  p_room_code text,
  p_participant_id uuid,
  p_session_secret text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(trim(coalesce(p_room_code, '')));
  v_hash text := public.hash_session_secret(p_session_secret);
  v_room record;
  v_participant record;
  v_round record;
  v_attempt record;
  v_puzzle record;
  v_queue_json jsonb;
  v_my_queue record;
begin
  select * into v_room from public.rooms where room_code = v_code;
  if not found then
    raise exception 'ROOM_NOT_FOUND: Room not found.';
  end if;

  select * into v_participant
  from public.participants
  where id = p_participant_id
    and room_id = v_room.id
    and session_token_hash = v_hash;

  if not found then
    raise exception 'UNAUTHORIZED_PARTICIPANT: Invalid participant session for this room.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = v_room.id
  order by round_number desc
  limit 1;

  if v_round.id is not null then
    select * into v_attempt
    from public.buzz_attempts
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and participant_id = v_participant.id;

    if found and v_attempt.status = 'pending' and now() > v_attempt.deadline_at then
      update public.buzz_attempts
      set status = 'expired',
          validated_at = now(),
          is_correct = false
      where id = v_attempt.id
      returning * into v_attempt;
    end if;

    if v_attempt.id is not null then
      select id, category, difficulty, puzzle_content, explanation
      into v_puzzle
      from public.puzzles
      where id = v_attempt.puzzle_id;
    end if;

    select * into v_my_queue
    from public.eligible_queue
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and participant_id = v_participant.id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'queue_position', eq.queue_position,
          'participant_id', eq.participant_id,
          'name', p.name,
          'team_name', p.team_name,
          'status', eq.status
        )
        order by eq.queue_position asc
      ),
      '[]'::jsonb
    )
    into v_queue_json
    from public.eligible_queue eq
    join public.participants p on p.id = eq.participant_id
    where eq.round_id = v_round.id
      and eq.round_cycle = v_round.active_cycle
      and eq.status in ('active', 'waiting');
  else
    v_queue_json := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'server_now', now(),
    'room', jsonb_build_object(
      'id', v_room.id,
      'name', v_room.name,
      'room_code', v_room.room_code,
      'status', v_room.status,
      'puzzle_timer_seconds', v_room.puzzle_timer_seconds,
      'english_points', v_room.english_points,
      'is_test_room', v_room.is_test_room
    ),
    'participant', jsonb_build_object(
      'id', v_participant.id,
      'room_id', v_participant.room_id,
      'name', v_participant.name,
      'team_name', v_participant.team_name,
      'connection_status', v_participant.connection_status,
      'total_english_points', v_participant.total_english_points,
      'is_disqualified', v_participant.is_disqualified
    ),
    'round', case
      when v_round.id is null then null
      else jsonb_build_object(
        'id', v_round.id,
        'round_number', v_round.round_number,
        'active_cycle', v_round.active_cycle,
        'status', v_round.status,
        'opened_at', v_round.opened_at,
        'closed_at', v_round.closed_at,
        'current_priority_participant_id', v_round.current_priority_participant_id
      )
    end,
    'attempt', case
      when v_attempt.id is null then null
      else jsonb_build_object(
        'id', v_attempt.id,
        'status', v_attempt.status,
        'assigned_at', v_attempt.assigned_at,
        'deadline_at', v_attempt.deadline_at,
        'submitted_at', v_attempt.submitted_at,
        'is_correct', v_attempt.is_correct,
        'queue_position', v_attempt.queue_position,
        'explanation', case when v_attempt.status <> 'pending' then v_puzzle.explanation else null end,
        'puzzle', jsonb_build_object(
          'id', v_puzzle.id,
          'category', v_puzzle.category,
          'difficulty', v_puzzle.difficulty,
          'puzzle_content', v_puzzle.puzzle_content
        )
      )
    end,
    'my_queue', case
      when v_my_queue.id is null then null
      else jsonb_build_object(
        'queue_position', v_my_queue.queue_position,
        'status', v_my_queue.status
      )
    end,
    'active_queue', v_queue_json
  );
end;
$$;

-- Update participant connection status
create or replace function public.set_participant_connection(
  p_participant_id uuid,
  p_session_secret text,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text := public.hash_session_secret(p_session_secret);
begin
  if p_status not in ('online', 'reconnecting', 'offline') then
    raise exception 'INVALID_STATUS: Invalid connection status.';
  end if;

  update public.participants
  set connection_status = p_status,
      last_seen_at = now()
  where id = p_participant_id
    and session_token_hash = v_hash;

  if not found then
    raise exception 'UNAUTHORIZED_PARTICIPANT: Invalid session.';
  end if;
end;
$$;

-- Request a buzz attempt atomically (idempotent per round cycle, prevents duplicate attempts & assigns puzzle)
create or replace function public.request_buzz(
  p_participant_id uuid,
  p_session_secret text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text := public.hash_session_secret(p_session_secret);
  v_participant record;
  v_room record;
  v_round record;
  v_existing record;
  v_puzzle record;
  v_attempt record;
begin
  select * into v_participant
  from public.participants
  where id = p_participant_id
    and session_token_hash = v_hash;

  if not found then
    raise exception 'UNAUTHORIZED_PARTICIPANT: Invalid participant session.';
  end if;

  if v_participant.is_disqualified then
    raise exception 'PARTICIPANT_DISQUALIFIED: You have been disqualified for this event.';
  end if;

  select * into v_room from public.rooms where id = v_participant.room_id for share;
  if v_room.status <> 'open' then
    raise exception 'ROOM_NOT_OPEN: Room is currently %.', v_room.status;
  end if;

  select * into v_round
  from public.rounds
  where room_id = v_room.id
  order by round_number desc
  limit 1
  for update;

  if not found or v_round.status <> 'open' then
    raise exception 'ROUND_CLOSED: The buzzer is not open right now.';
  end if;

  -- Idempotency: return existing attempt in this round cycle if already created
  select * into v_existing
  from public.buzz_attempts
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle
    and participant_id = v_participant.id
  for update;

  if found then
    if v_existing.status = 'pending' and now() > v_existing.deadline_at then
      update public.buzz_attempts
      set status = 'expired',
          validated_at = now(),
          is_correct = false
      where id = v_existing.id
      returning * into v_existing;
    end if;

    select id, category, difficulty, puzzle_content, explanation
    into v_puzzle
    from public.puzzles
    where id = v_existing.puzzle_id;

    return jsonb_build_object(
      'server_now', now(),
      'already_existed', true,
      'attempt', jsonb_build_object(
        'id', v_existing.id,
        'status', v_existing.status,
        'assigned_at', v_existing.assigned_at,
        'deadline_at', v_existing.deadline_at,
        'submitted_at', v_existing.submitted_at,
        'is_correct', v_existing.is_correct,
        'queue_position', v_existing.queue_position,
        'explanation', case when v_existing.status <> 'pending' then v_puzzle.explanation else null end,
        'puzzle', jsonb_build_object(
          'id', v_puzzle.id,
          'category', v_puzzle.category,
          'difficulty', v_puzzle.difficulty,
          'puzzle_content', v_puzzle.puzzle_content
        )
      )
    );
  end if;

  -- Select an active puzzle avoiding repeats in the current round and for this participant
  select p.* into v_puzzle
  from public.puzzles p
  where p.is_active = true
    and not exists (
      select 1 from public.buzz_attempts ba
      where ba.round_id = v_round.id
        and ba.round_cycle = v_round.active_cycle
        and ba.puzzle_id = p.id
    )
    and not exists (
      select 1 from public.buzz_attempts ba2
      where ba2.room_id = v_room.id
        and ba2.participant_id = v_participant.id
        and ba2.puzzle_id = p.id
    )
  order by random()
  limit 1;

  -- Fallback 1: unused in current round cycle
  if not found then
    select p.* into v_puzzle
    from public.puzzles p
    where p.is_active = true
      and not exists (
        select 1 from public.buzz_attempts ba
        where ba.round_id = v_round.id
          and ba.round_cycle = v_round.active_cycle
          and ba.puzzle_id = p.id
      )
    order by random()
    limit 1;
  end if;

  -- Fallback 2: any active puzzle if >100 attempts in one cycle
  if not found then
    select p.* into v_puzzle
    from public.puzzles p
    where p.is_active = true
    order by random()
    limit 1;
  end if;

  if not found then
    raise exception 'NO_PUZZLES_AVAILABLE: Puzzle bank has no active puzzles.';
  end if;

  insert into public.buzz_attempts (
    room_id,
    round_id,
    round_cycle,
    participant_id,
    puzzle_id,
    status,
    assigned_at,
    deadline_at
  )
  values (
    v_room.id,
    v_round.id,
    v_round.active_cycle,
    v_participant.id,
    v_puzzle.id,
    'pending',
    now(),
    now() + make_interval(secs => v_room.puzzle_timer_seconds)
  )
  returning * into v_attempt;

  insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
  values (
    v_room.id,
    v_round.id,
    'buzz_requested',
    v_participant.id,
    jsonb_build_object('attempt_id', v_attempt.id, 'puzzle_category', v_puzzle.category)
  );

  perform public.sync_room_live_state(v_room.id);

  return jsonb_build_object(
    'server_now', now(),
    'already_existed', false,
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'status', v_attempt.status,
      'assigned_at', v_attempt.assigned_at,
      'deadline_at', v_attempt.deadline_at,
      'submitted_at', null,
      'is_correct', null,
      'queue_position', null,
      'explanation', null,
      'puzzle', jsonb_build_object(
        'id', v_puzzle.id,
        'category', v_puzzle.category,
        'difficulty', v_puzzle.difficulty,
        'puzzle_content', v_puzzle.puzzle_content
      )
    )
  );
end;
$$;

-- Submit and validate puzzle answer atomically (server-ordered queue + single point award)
create or replace function public.submit_puzzle_answer(
  p_attempt_id uuid,
  p_participant_id uuid,
  p_session_secret text,
  p_answer text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text := public.hash_session_secret(p_session_secret);
  v_participant record;
  v_attempt record;
  v_room record;
  v_round record;
  v_puzzle record;
  v_norm_submitted text;
  v_is_match boolean := false;
  v_next_pos int;
  v_has_active boolean;
  v_queue_status text;
  v_score_id uuid;
  v_points_awarded int := 0;
  v_new_total int;
begin
  select * into v_participant
  from public.participants
  where id = p_participant_id
    and session_token_hash = v_hash
  for update;

  if not found then
    raise exception 'UNAUTHORIZED_PARTICIPANT: Invalid participant session.';
  end if;

  select * into v_attempt
  from public.buzz_attempts
  where id = p_attempt_id
    and participant_id = v_participant.id
  for update;

  if not found then
    raise exception 'ATTEMPT_NOT_FOUND: Buzz attempt not found.';
  end if;

  select * into v_puzzle from public.puzzles where id = v_attempt.puzzle_id;
  select * into v_room from public.rooms where id = v_attempt.room_id for share;

  -- Lock round row BEFORE checking/assigning queue_position to serialize concurrent submissions
  select * into v_round
  from public.rounds
  where id = v_attempt.round_id
  for update;

  -- Idempotent replay protection: never re-evaluate or double-award points
  if v_attempt.status <> 'pending' then
    return jsonb_build_object(
      'already_submitted', true,
      'status', v_attempt.status,
      'is_correct', coalesce(v_attempt.is_correct, false),
      'queue_position', v_attempt.queue_position,
      'points_awarded', 0,
      'total_english_points', v_participant.total_english_points,
      'explanation', v_puzzle.explanation,
      'message', case
        when v_attempt.status = 'correct' then 'Your correct submission was already recorded.'
        when v_attempt.status = 'expired' then 'Time expired on this attempt.'
        else 'Your answer was already submitted.'
      end
    );
  end if;

  if v_room.status <> 'open' then
    raise exception 'ROOM_NOT_OPEN: Room is currently %.', v_room.status;
  end if;

  if v_round.status <> 'open' or v_round.active_cycle <> v_attempt.round_cycle then
    update public.buzz_attempts
    set status = 'expired',
        submitted_at = now(),
        validated_at = now(),
        is_correct = false
    where id = v_attempt.id;

    return jsonb_build_object(
      'already_submitted', false,
      'status', 'expired',
      'is_correct', false,
      'queue_position', null,
      'points_awarded', 0,
      'total_english_points', v_participant.total_english_points,
      'explanation', v_puzzle.explanation,
      'message', 'The round closed before your answer was validated.'
    );
  end if;

  -- Server-side deadline check
  if now() > v_attempt.deadline_at then
    update public.buzz_attempts
    set status = 'expired',
        submitted_at = now(),
        validated_at = now(),
        is_correct = false
    where id = v_attempt.id;

    insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
    values (
      v_room.id,
      v_round.id,
      'buzz_expired',
      v_participant.id,
      jsonb_build_object('attempt_id', v_attempt.id)
    );

    perform public.sync_room_live_state(v_room.id);

    return jsonb_build_object(
      'already_submitted', false,
      'status', 'expired',
      'is_correct', false,
      'queue_position', null,
      'points_awarded', 0,
      'total_english_points', v_participant.total_english_points,
      'explanation', v_puzzle.explanation,
      'message', 'Time is up! The 20-second limit expired before the server received your answer.'
    );
  end if;

  v_norm_submitted := public.normalize_answer(p_answer);

  if char_length(v_norm_submitted) > 0 then
    if v_norm_submitted = public.normalize_answer(v_puzzle.correct_answer) then
      v_is_match := true;
    else
      select exists (
        select 1
        from unnest(v_puzzle.accepted_answers) as alt
        where public.normalize_answer(alt) = v_norm_submitted
      )
      into v_is_match;
    end if;
  end if;

  if not v_is_match then
    update public.buzz_attempts
    set status = 'incorrect',
        submitted_answer = left(trim(coalesce(p_answer, '')), 200),
        submitted_at = now(),
        validated_at = now(),
        is_correct = false
    where id = v_attempt.id;

    insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
    values (
      v_room.id,
      v_round.id,
      'buzz_incorrect',
      v_participant.id,
      jsonb_build_object('attempt_id', v_attempt.id)
    );

    perform public.sync_room_live_state(v_room.id);

    return jsonb_build_object(
      'already_submitted', false,
      'status', 'incorrect',
      'is_correct', false,
      'queue_position', null,
      'points_awarded', 0,
      'total_english_points', v_participant.total_english_points,
      'explanation', v_puzzle.explanation,
      'message', 'Not quite! Wait for the next round.'
    );
  end if;

  -- Correct answer: compute deterministic atomic queue position
  select coalesce(max(queue_position), 0) + 1
  into v_next_pos
  from public.eligible_queue
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle;

  select exists (
    select 1
    from public.eligible_queue
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and status = 'active'
  )
  into v_has_active;

  v_queue_status := case when not v_has_active then 'active' else 'waiting' end;

  update public.buzz_attempts
  set status = 'correct',
      submitted_answer = left(trim(coalesce(p_answer, '')), 200),
      submitted_at = now(),
      validated_at = now(),
      is_correct = true,
      queue_position = v_next_pos
  where id = v_attempt.id;

  insert into public.eligible_queue (
    round_id,
    round_cycle,
    participant_id,
    buzz_attempt_id,
    queue_position,
    status
  )
  values (
    v_round.id,
    v_round.active_cycle,
    v_participant.id,
    v_attempt.id,
    v_next_pos,
    v_queue_status
  );

  if v_queue_status = 'active' then
    update public.rounds
    set current_priority_participant_id = v_participant.id
    where id = v_round.id;
  end if;

  -- Award English challenge points strictly once per attempt
  insert into public.score_events (
    room_id,
    participant_id,
    round_id,
    buzz_attempt_id,
    points,
    reason
  )
  values (
    v_room.id,
    v_participant.id,
    v_round.id,
    v_attempt.id,
    v_room.english_points,
    'english_challenge_solved'
  )
  on conflict (buzz_attempt_id) do nothing
  returning id into v_score_id;

  if v_score_id is not null and v_room.english_points > 0 then
    v_points_awarded := v_room.english_points;
    update public.participants
    set total_english_points = total_english_points + v_points_awarded
    where id = v_participant.id
    returning total_english_points into v_new_total;
  else
    v_new_total := v_participant.total_english_points;
  end if;

  insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
  values (
    v_room.id,
    v_round.id,
    'buzz_correct',
    v_participant.id,
    jsonb_build_object(
      'attempt_id', v_attempt.id,
      'queue_position', v_next_pos,
      'points_awarded', v_points_awarded
    )
  );

  perform public.sync_room_live_state(v_room.id);

  return jsonb_build_object(
    'already_submitted', false,
    'status', 'correct',
    'is_correct', true,
    'queue_position', v_next_pos,
    'points_awarded', v_points_awarded,
    'total_english_points', v_new_total,
    'explanation', v_puzzle.explanation,
    'message', 'Correct! You are qualified in the answer queue.'
  );
end;
$$;

-- Participant withdraws from queue cleanly
create or replace function public.withdraw_from_queue(
  p_participant_id uuid,
  p_session_secret text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text := public.hash_session_secret(p_session_secret);
  v_participant record;
  v_round record;
  v_entry record;
  v_next record;
begin
  select * into v_participant
  from public.participants
  where id = p_participant_id
    and session_token_hash = v_hash;

  if not found then
    raise exception 'UNAUTHORIZED_PARTICIPANT: Invalid session.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = v_participant.room_id
  order by round_number desc
  limit 1
  for update;

  if not found then
    return jsonb_build_object('ok', true);
  end if;

  select * into v_entry
  from public.eligible_queue
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle
    and participant_id = v_participant.id
    and status in ('active', 'waiting')
  for update;

  if not found then
    return jsonb_build_object('ok', true);
  end if;

  update public.eligible_queue
  set status = 'withdrawn'
  where id = v_entry.id;

  if v_entry.status = 'active' then
    select * into v_next
    from public.eligible_queue
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and status = 'waiting'
    order by queue_position asc
    limit 1
    for update;

    if found then
      update public.eligible_queue set status = 'active' where id = v_next.id;
      update public.rounds set current_priority_participant_id = v_next.participant_id where id = v_round.id;
    else
      update public.rounds set current_priority_participant_id = null where id = v_round.id;
    end if;
  end if;

  insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
  values (v_participant.room_id, v_round.id, 'participant_withdrew', v_participant.id, '{}'::jsonb);

  perform public.sync_room_live_state(v_participant.room_id);

  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Admin & Host RPCs (Enforce is_admin() strictly)
-- ---------------------------------------------------------------------------

create or replace function public.admin_get_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total_rooms int;
  v_active_rooms int;
  v_total_participants int;
  v_completed_rounds int;
  v_total_points bigint;
  v_test_rooms int;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  select count(*) into v_total_rooms from public.rooms where is_test_room = false;
  select count(*) into v_active_rooms from public.rooms where is_test_room = false and status = 'open';
  select count(*) into v_total_participants
  from public.participants p
  join public.rooms r on r.id = p.room_id
  where r.is_test_room = false;

  select count(*) into v_completed_rounds
  from public.rounds rd
  join public.rooms r on r.id = rd.room_id
  where r.is_test_room = false and rd.status = 'completed';

  select coalesce(sum(se.points), 0) into v_total_points
  from public.score_events se
  join public.rooms r on r.id = se.room_id
  where r.is_test_room = false;

  select count(*) into v_test_rooms from public.rooms where is_test_room = true;

  return jsonb_build_object(
    'total_rooms', v_total_rooms,
    'active_rooms', v_active_rooms,
    'total_participants', v_total_participants,
    'total_completed_rounds', v_completed_rounds,
    'total_english_points_awarded', v_total_points,
    'test_rooms_count', v_test_rooms
  );
end;
$$;

create or replace function public.admin_create_room(
  p_name text,
  p_room_code text,
  p_description text default null,
  p_max_participants int default null,
  p_puzzle_timer_seconds int default 20,
  p_english_points int default 5,
  p_status text default 'open',
  p_is_test_room boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_room_code, '')));
  v_room record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  if exists (select 1 from public.rooms where room_code = v_code) then
    raise exception 'DUPLICATE_ROOM_CODE: Room code "%" is already in use.', v_code;
  end if;

  insert into public.rooms (
    name,
    room_code,
    description,
    max_participants,
    puzzle_timer_seconds,
    english_points,
    status,
    is_test_room,
    created_by
  )
  values (
    trim(p_name),
    v_code,
    nullif(trim(coalesce(p_description, '')), ''),
    p_max_participants,
    coalesce(p_puzzle_timer_seconds, 20),
    coalesce(p_english_points, 5),
    coalesce(p_status, 'open'),
    coalesce(p_is_test_room, false),
    auth.uid()
  )
  returning * into v_room;

  insert into public.rounds (room_id, round_number, active_cycle, status)
  values (v_room.id, 1, 1, 'waiting');

  insert into public.room_events (room_id, event_type, metadata)
  values (
    v_room.id,
    'room_created',
    jsonb_build_object('room_code', v_room.room_code, 'is_test_room', v_room.is_test_room)
  );

  perform public.sync_room_live_state(v_room.id);

  return to_jsonb(v_room);
end;
$$;

create or replace function public.admin_update_room_status(
  p_room_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  if p_status not in ('draft', 'open', 'paused', 'closed') then
    raise exception 'INVALID_STATUS: Unsupported room status "%".', p_status;
  end if;

  update public.rooms
  set status = p_status
  where id = p_room_id
  returning * into v_room;

  if not found then
    raise exception 'ROOM_NOT_FOUND: Room does not exist.';
  end if;

  if p_status = 'closed' then
    update public.rounds
    set status = 'closed',
        closed_at = now()
    where room_id = p_room_id
      and status = 'open';
  end if;

  insert into public.room_events (room_id, event_type, metadata)
  values (v_room.id, 'room_status_changed', jsonb_build_object('status', p_status));

  perform public.sync_room_live_state(v_room.id);

  return to_jsonb(v_room);
end;
$$;

create or replace function public.admin_delete_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  delete from public.rooms where id = p_room_id;
  if not found then
    raise exception 'ROOM_NOT_FOUND: Room does not exist.';
  end if;
end;
$$;

create or replace function public.host_open_buzzer(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_round record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND: Room not found.';
  end if;

  if v_room.status <> 'open' then
    raise exception 'ROOM_NOT_OPEN: Open the room first before opening the buzzer.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = v_room.id
  order by round_number desc
  limit 1
  for update;

  if not found then
    insert into public.rounds (room_id, round_number, active_cycle, status, opened_at)
    values (v_room.id, 1, 1, 'open', now())
    returning * into v_round;
  elsif v_round.status = 'open' then
    return to_jsonb(v_round);
  elsif v_round.status = 'completed' then
    raise exception 'ROUND_COMPLETED: This round is already completed. Start Next Round to open the buzzer.';
  else
    update public.rounds
    set status = 'open',
        opened_at = coalesce(opened_at, now()),
        closed_at = null
    where id = v_round.id
    returning * into v_round;
  end if;

  insert into public.room_events (room_id, round_id, event_type, metadata)
  values (v_room.id, v_round.id, 'buzzer_opened', jsonb_build_object('round_number', v_round.round_number));

  perform public.sync_room_live_state(v_room.id);

  return to_jsonb(v_round);
end;
$$;

create or replace function public.host_close_buzzer(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = p_room_id
  order by round_number desc
  limit 1
  for update;

  if not found then
    raise exception 'ROUND_NOT_FOUND: No active round found.';
  end if;

  if v_round.status = 'open' then
    update public.rounds
    set status = 'closed',
        closed_at = now()
    where id = v_round.id
    returning * into v_round;

    update public.buzz_attempts
    set status = 'expired',
        validated_at = now(),
        is_correct = false
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and status = 'pending'
      and now() > deadline_at;

    insert into public.room_events (room_id, round_id, event_type, metadata)
    values (p_room_id, v_round.id, 'buzzer_closed', jsonb_build_object('round_number', v_round.round_number));

    perform public.sync_room_live_state(p_room_id);
  end if;

  return to_jsonb(v_round);
end;
$$;

-- Reset current round: clears active queue & advances active_cycle WITHOUT deleting historical records
create or replace function public.host_reset_round(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = p_room_id
  order by round_number desc
  limit 1
  for update;

  if not found then
    raise exception 'ROUND_NOT_FOUND: No round found for room.';
  end if;

  update public.eligible_queue
  set status = 'skipped'
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle
    and status in ('active', 'waiting');

  update public.buzz_attempts
  set status = 'expired',
      validated_at = now(),
      is_correct = false
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle
    and status = 'pending';

  update public.rounds
  set status = 'waiting',
      active_cycle = active_cycle + 1,
      opened_at = null,
      closed_at = now(),
      current_priority_participant_id = null
  where id = v_round.id
  returning * into v_round;

  insert into public.room_events (room_id, round_id, event_type, metadata)
  values (
    p_room_id,
    v_round.id,
    'round_reset',
    jsonb_build_object('round_number', v_round.round_number, 'new_cycle', v_round.active_cycle)
  );

  perform public.sync_room_live_state(p_room_id);

  return to_jsonb(v_round);
end;
$$;

create or replace function public.host_next_round(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current record;
  v_next_num int;
  v_new_round record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  select * into v_current
  from public.rounds
  where room_id = p_room_id
  order by round_number desc
  limit 1
  for update;

  if found and v_current.status = 'open' then
    raise exception 'ROUND_STILL_OPEN: Close the current round buzzer before starting the next round.';
  end if;

  if found and v_current.status = 'waiting' then
    -- Mark unused waiting entries as closed before creating next round
    update public.rounds set status = 'closed', closed_at = now() where id = v_current.id;
  end if;

  v_next_num := coalesce(v_current.round_number, 0) + 1;

  insert into public.rounds (room_id, round_number, active_cycle, status)
  values (p_room_id, v_next_num, 1, 'waiting')
  returning * into v_new_round;

  insert into public.room_events (room_id, round_id, event_type, metadata)
  values (p_room_id, v_new_round.id, 'round_created', jsonb_build_object('round_number', v_next_num));

  perform public.sync_room_live_state(p_room_id);

  return to_jsonb(v_new_round);
end;
$$;

create or replace function public.host_record_priority_outcome(
  p_room_id uuid,
  p_outcome text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
  v_active record;
  v_participant record;
  v_next record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  if p_outcome not in ('correct', 'incorrect', 'skipped') then
    raise exception 'INVALID_OUTCOME: Outcome must be correct, incorrect, or skipped.';
  end if;

  select * into v_round
  from public.rounds
  where room_id = p_room_id
  order by round_number desc
  limit 1
  for update;

  if not found then
    raise exception 'ROUND_NOT_FOUND: No round found.';
  end if;

  select * into v_active
  from public.eligible_queue
  where round_id = v_round.id
    and round_cycle = v_round.active_cycle
    and status = 'active'
  order by queue_position asc
  limit 1
  for update;

  if not found then
    raise exception 'NO_PRIORITY_PARTICIPANT: There is no eligible participant at the front of the queue.';
  end if;

  select * into v_participant from public.participants where id = v_active.participant_id;

  update public.eligible_queue
  set status = p_outcome
  where id = v_active.id;

  insert into public.round_results (room_id, round_id, participant_id, team_name, result)
  values (p_room_id, v_round.id, v_participant.id, v_participant.team_name, p_outcome);

  if p_outcome = 'correct' then
    update public.rounds
    set status = 'completed',
        closed_at = now(),
        current_priority_participant_id = null
    where id = v_round.id
    returning * into v_round;

    update public.buzz_attempts
    set status = 'expired',
        validated_at = now(),
        is_correct = false
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and status = 'pending';
  else
    select * into v_next
    from public.eligible_queue
    where round_id = v_round.id
      and round_cycle = v_round.active_cycle
      and status = 'waiting'
    order by queue_position asc
    limit 1
    for update;

    if found then
      update public.eligible_queue set status = 'active' where id = v_next.id;
      update public.rounds
      set current_priority_participant_id = v_next.participant_id
      where id = v_round.id
      returning * into v_round;
    else
      update public.rounds
      set current_priority_participant_id = null
      where id = v_round.id
      returning * into v_round;
    end if;
  end if;

  insert into public.room_events (room_id, round_id, event_type, participant_id, metadata)
  values (
    p_room_id,
    v_round.id,
    'main_quiz_' || p_outcome,
    v_participant.id,
    jsonb_build_object('queue_position', v_active.queue_position, 'team_name', v_participant.team_name)
  );

  perform public.sync_room_live_state(p_room_id);

  return to_jsonb(v_round);
end;
$$;

create or replace function public.host_disqualify_participant(
  p_room_id uuid,
  p_participant_id uuid,
  p_disqualify boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
  v_entry record;
  v_next record;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  update public.participants
  set is_disqualified = p_disqualify
  where id = p_participant_id
    and room_id = p_room_id;

  if p_disqualify then
    select * into v_round
    from public.rounds
    where room_id = p_room_id
    order by round_number desc
    limit 1
    for update;

    if found then
      select * into v_entry
      from public.eligible_queue
      where round_id = v_round.id
        and round_cycle = v_round.active_cycle
        and participant_id = p_participant_id
        and status in ('active', 'waiting')
      for update;

      if found then
        update public.eligible_queue set status = 'disqualified' where id = v_entry.id;

        if v_entry.status = 'active' then
          select * into v_next
          from public.eligible_queue
          where round_id = v_round.id
            and round_cycle = v_round.active_cycle
            and status = 'waiting'
          order by queue_position asc
          limit 1
          for update;

          if found then
            update public.eligible_queue set status = 'active' where id = v_next.id;
            update public.rounds set current_priority_participant_id = v_next.participant_id where id = v_round.id;
          else
            update public.rounds set current_priority_participant_id = null where id = v_round.id;
          end if;
        end if;
      end if;
    end if;
  end if;

  insert into public.room_events (room_id, event_type, participant_id, metadata)
  values (p_room_id, case when p_disqualify then 'participant_disqualified' else 'participant_reinstated' end, p_participant_id, '{}'::jsonb);

  perform public.sync_room_live_state(p_room_id);
end;
$$;

-- Event-Day Test Mode setup & reset (strictly isolated with is_test_room = true)
create or replace function public.admin_reset_test_mode()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room record;
  v_round record;
  v_p1 record;
  v_p2 record;
  v_p3 record;
  v_puzzle1 uuid;
  v_puzzle2 uuid;
  v_a1 uuid;
  v_a2 uuid;
begin
  if not public.is_admin() then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;

  delete from public.rooms where is_test_room = true;

  insert into public.rooms (
    name,
    room_code,
    description,
    status,
    max_participants,
    puzzle_timer_seconds,
    english_points,
    is_test_room,
    created_by
  )
  values (
    'Event-Day Rehearsal Room',
    'TESTBUZZ',
    'Isolated test-mode room for pre-event simulation and health verification.',
    'open',
    50,
    20,
    5,
    true,
    auth.uid()
  )
  returning * into v_room;

  insert into public.rounds (room_id, round_number, active_cycle, status, opened_at)
  values (v_room.id, 1, 1, 'open', now())
  returning * into v_round;

  insert into public.participants (room_id, name, team_name, session_token_hash, connection_status, total_english_points)
  values (v_room.id, 'Rahul (Sample)', 'Team Alpha', public.hash_session_secret('test-secret-alpha-0001'), 'online', 5)
  returning * into v_p1;

  insert into public.participants (room_id, name, team_name, session_token_hash, connection_status, total_english_points)
  values (v_room.id, 'Priya (Sample)', 'Team Beta', public.hash_session_secret('test-secret-beta-0002'), 'online', 5)
  returning * into v_p2;

  insert into public.participants (room_id, name, team_name, session_token_hash, connection_status, total_english_points)
  values (v_room.id, 'Arun (Sample)', 'Team Gamma', public.hash_session_secret('test-secret-gamma-0003'), 'online', 0)
  returning * into v_p3;

  select id into v_puzzle1 from public.puzzles where is_active = true order by code asc limit 1;
  select id into v_puzzle2 from public.puzzles where is_active = true order by code asc offset 1 limit 1;

  if v_puzzle1 is not null and v_puzzle2 is not null then
    insert into public.buzz_attempts (room_id, round_id, round_cycle, participant_id, puzzle_id, status, submitted_answer, assigned_at, deadline_at, submitted_at, validated_at, is_correct, queue_position)
    values (v_room.id, v_round.id, 1, v_p1.id, v_puzzle1, 'correct', 'sample', now() - interval '12 seconds', now() + interval '8 seconds', now() - interval '6 seconds', now() - interval '6 seconds', true, 1)
    returning id into v_a1;

    insert into public.buzz_attempts (room_id, round_id, round_cycle, participant_id, puzzle_id, status, submitted_answer, assigned_at, deadline_at, submitted_at, validated_at, is_correct, queue_position)
    values (v_room.id, v_round.id, 1, v_p2.id, v_puzzle2, 'correct', 'sample', now() - interval '10 seconds', now() + interval '10 seconds', now() - interval '4 seconds', now() - interval '4 seconds', true, 2)
    returning id into v_a2;

    insert into public.eligible_queue (round_id, round_cycle, participant_id, buzz_attempt_id, queue_position, status)
    values
      (v_round.id, 1, v_p1.id, v_a1, 1, 'active'),
      (v_round.id, 1, v_p2.id, v_a2, 2, 'waiting');

    update public.rounds set current_priority_participant_id = v_p1.id where id = v_round.id;

    insert into public.score_events (room_id, participant_id, round_id, buzz_attempt_id, points, reason)
    values
      (v_room.id, v_p1.id, v_round.id, v_a1, 5, 'test_mode_seed'),
      (v_room.id, v_p2.id, v_round.id, v_a2, 5, 'test_mode_seed');
  end if;

  perform public.sync_room_live_state(v_room.id);

  return to_jsonb(v_room);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants & Realtime Publication
-- ---------------------------------------------------------------------------
grant execute on function public.get_safe_puzzle_catalog() to anon, authenticated;
grant execute on function public.get_room_public_info(text) to anon, authenticated;
grant execute on function public.join_room(text, text, text, text) to anon, authenticated;
grant execute on function public.get_participant_state(text, uuid, text) to anon, authenticated;
grant execute on function public.set_participant_connection(uuid, text, text) to anon, authenticated;
grant execute on function public.request_buzz(uuid, text) to anon, authenticated;
grant execute on function public.submit_puzzle_answer(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.withdraw_from_queue(uuid, text) to anon, authenticated;

grant execute on function public.admin_get_dashboard_stats() to authenticated;
grant execute on function public.admin_create_room(text, text, text, int, int, int, text, boolean) to authenticated;
grant execute on function public.admin_update_room_status(uuid, text) to authenticated;
grant execute on function public.admin_delete_room(uuid) to authenticated;
grant execute on function public.host_open_buzzer(uuid) to authenticated;
grant execute on function public.host_close_buzzer(uuid) to authenticated;
grant execute on function public.host_reset_round(uuid) to authenticated;
grant execute on function public.host_next_round(uuid) to authenticated;
grant execute on function public.host_record_priority_outcome(uuid, text) to authenticated;
grant execute on function public.host_disqualify_participant(uuid, uuid, boolean) to authenticated;
grant execute on function public.admin_reset_test_mode() to authenticated;

-- Add tables to Supabase Realtime publication safely
do $$
declare
  t text;
  tables text[] := array[
    'room_live_state',
    'rooms',
    'rounds',
    'participants',
    'buzz_attempts',
    'eligible_queue',
    'round_results',
    'score_events'
  ];
begin
  foreach t in array tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
