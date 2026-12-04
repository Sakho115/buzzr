-- BUZZR Migration 004: Simplified Password-Based Admin Access RPCs
-- Preserves strict table-level RLS while allowing organizer operations via the hardcoded admin passcode
-- without requiring external Supabase Auth user setup.

create or replace function public.require_admin_access(p_passcode text default null)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_admin() or coalesce(p_passcode, '') = 'Paelc@sakho2026') then
    raise exception 'UNAUTHORIZED: Admin privileges required.';
  end if;
end;
$$;

create or replace function public.admin_get_dashboard_stats_v2(p_passcode text)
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
  perform public.require_admin_access(p_passcode);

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

create or replace function public.admin_list_rooms_v2(p_passcode text)
returns setof public.rooms
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_admin_access(p_passcode);
  return query
    select * from public.rooms order by created_at desc;
end;
$$;

create or replace function public.admin_create_room_v2(
  p_name text,
  p_room_code text,
  p_description text default null,
  p_max_participants int default null,
  p_puzzle_timer_seconds int default 20,
  p_english_points int default 5,
  p_status text default 'open',
  p_is_test_room boolean default false,
  p_passcode text default null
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
  perform public.require_admin_access(p_passcode);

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

create or replace function public.admin_update_room_status_v2(
  p_room_id uuid,
  p_status text,
  p_passcode text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
begin
  perform public.require_admin_access(p_passcode);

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

create or replace function public.admin_delete_room_v2(
  p_room_id uuid,
  p_passcode text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin_access(p_passcode);

  delete from public.rooms where id = p_room_id;
  if not found then
    raise exception 'ROOM_NOT_FOUND: Room does not exist.';
  end if;
end;
$$;

create or replace function public.admin_get_host_snapshot_v2(
  p_passcode text,
  p_room_id uuid default null,
  p_room_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_current_round record;
  v_rounds jsonb;
  v_participants jsonb;
  v_queue jsonb;
  v_attempts jsonb;
  v_results jsonb;
  v_scores jsonb;
  v_events jsonb;
  v_total_participants int := 0;
  v_buzz_attempts int := 0;
  v_correct_challenges int := 0;
  v_incorrect_challenges int := 0;
  v_pending_attempts int := 0;
  v_eligible_participants int := 0;
begin
  perform public.require_admin_access(p_passcode);

  if p_room_id is not null then
    select * into v_room from public.rooms where id = p_room_id;
  else
    select * into v_room from public.rooms where room_code = upper(trim(coalesce(p_room_code, '')));
  end if;

  if not found then
    raise exception 'ROOM_NOT_FOUND: Room not found.';
  end if;

  select * into v_current_round
  from public.rounds
  where room_id = v_room.id
  order by round_number desc
  limit 1;

  if v_current_round.id is not null then
    update public.buzz_attempts
    set status = 'expired',
        validated_at = now(),
        is_correct = false
    where round_id = v_current_round.id
      and round_cycle = v_current_round.active_cycle
      and status = 'pending'
      and now() > deadline_at;
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.round_number desc), '[]'::jsonb)
  into v_rounds
  from public.rounds r
  where r.room_id = v_room.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'room_id', p.room_id,
        'name', p.name,
        'team_name', p.team_name,
        'connection_status', p.connection_status,
        'total_english_points', p.total_english_points,
        'is_disqualified', p.is_disqualified,
        'created_at', p.created_at,
        'last_seen_at', p.last_seen_at
      )
      order by p.total_english_points desc, p.created_at asc
    ),
    '[]'::jsonb
  )
  into v_participants
  from public.participants p
  where p.room_id = v_room.id;

  select count(*) into v_total_participants from public.participants where room_id = v_room.id;

  if v_current_round.id is not null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'queue_position', eq.queue_position,
          'participant_id', eq.participant_id,
          'name', p.name,
          'team_name', p.team_name,
          'status', eq.status,
          'created_at', eq.created_at
        )
        order by eq.queue_position asc
      ),
      '[]'::jsonb
    )
    into v_queue
    from public.eligible_queue eq
    join public.participants p on p.id = eq.participant_id
    where eq.round_id = v_current_round.id
      and eq.round_cycle = v_current_round.active_cycle
      and eq.status in ('active', 'waiting');

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', ba.id,
          'participant_id', ba.participant_id,
          'participant_name', p.name,
          'team_name', p.team_name,
          'status', ba.status,
          'assigned_at', ba.assigned_at,
          'deadline_at', ba.deadline_at,
          'submitted_at', ba.submitted_at,
          'queue_position', ba.queue_position
        )
        order by ba.assigned_at asc
      ),
      '[]'::jsonb
    )
    into v_attempts
    from public.buzz_attempts ba
    join public.participants p on p.id = ba.participant_id
    where ba.round_id = v_current_round.id
      and ba.round_cycle = v_current_round.active_cycle;

    select
      count(*),
      count(*) filter (where status = 'correct'),
      count(*) filter (where status in ('incorrect', 'expired')),
      count(*) filter (where status = 'pending')
    into v_buzz_attempts, v_correct_challenges, v_incorrect_challenges, v_pending_attempts
    from public.buzz_attempts
    where round_id = v_current_round.id
      and round_cycle = v_current_round.active_cycle;

    select count(*)
    into v_eligible_participants
    from public.eligible_queue
    where round_id = v_current_round.id
      and round_cycle = v_current_round.active_cycle
      and status in ('active', 'waiting');
  else
    v_queue := '[]'::jsonb;
    v_attempts := '[]'::jsonb;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rr.id,
        'room_id', rr.room_id,
        'round_id', rr.round_id,
        'round_number', rd.round_number,
        'participant_id', rr.participant_id,
        'participant_name', p.name,
        'team_name', rr.team_name,
        'result', rr.result,
        'created_at', rr.created_at
      )
      order by rr.created_at desc
    ),
    '[]'::jsonb
  )
  into v_results
  from (
    select * from public.round_results
    where room_id = v_room.id
    order by created_at desc
    limit 50
  ) rr
  left join public.participants p on p.id = rr.participant_id
  left join public.rounds rd on rd.id = rr.round_id;

  select coalesce(jsonb_agg(to_jsonb(se) order by se.created_at desc), '[]'::jsonb)
  into v_scores
  from (
    select * from public.score_events
    where room_id = v_room.id
    order by created_at desc
    limit 100
  ) se;

  select coalesce(jsonb_agg(to_jsonb(re) order by re.created_at desc), '[]'::jsonb)
  into v_events
  from (
    select * from public.room_events
    where room_id = v_room.id
    order by created_at desc
    limit 50
  ) re;

  return jsonb_build_object(
    'room', to_jsonb(v_room),
    'current_round', case when v_current_round.id is null then null else to_jsonb(v_current_round) end,
    'rounds', v_rounds,
    'participants', v_participants,
    'active_queue', v_queue,
    'round_attempts', v_attempts,
    'round_results', v_results,
    'score_events', v_scores,
    'room_events', v_events,
    'stats', jsonb_build_object(
      'total_participants', v_total_participants,
      'buzz_attempts', v_buzz_attempts,
      'correct_challenges', v_correct_challenges,
      'incorrect_challenges', v_incorrect_challenges,
      'pending_attempts', v_pending_attempts,
      'eligible_participants', v_eligible_participants
    )
  );
end;
$$;

create or replace function public.host_open_buzzer_v2(p_room_id uuid, p_passcode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_round record;
begin
  perform public.require_admin_access(p_passcode);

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

create or replace function public.host_close_buzzer_v2(p_room_id uuid, p_passcode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
begin
  perform public.require_admin_access(p_passcode);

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

create or replace function public.host_reset_round_v2(p_room_id uuid, p_passcode text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
begin
  perform public.require_admin_access(p_passcode);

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

create or replace function public.host_next_round_v2(p_room_id uuid, p_passcode text)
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
  perform public.require_admin_access(p_passcode);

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

create or replace function public.host_record_priority_outcome_v2(
  p_room_id uuid,
  p_outcome text,
  p_passcode text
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
  perform public.require_admin_access(p_passcode);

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

create or replace function public.host_disqualify_participant_v2(
  p_room_id uuid,
  p_participant_id uuid,
  p_disqualify boolean,
  p_passcode text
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
  perform public.require_admin_access(p_passcode);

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

create or replace function public.admin_reset_test_mode_v2(p_passcode text)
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
  perform public.require_admin_access(p_passcode);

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

grant execute on function public.admin_get_dashboard_stats_v2(text) to anon, authenticated;
grant execute on function public.admin_list_rooms_v2(text) to anon, authenticated;
grant execute on function public.admin_create_room_v2(text, text, text, int, int, int, text, boolean, text) to anon, authenticated;
grant execute on function public.admin_update_room_status_v2(uuid, text, text) to anon, authenticated;
grant execute on function public.admin_delete_room_v2(uuid, text) to anon, authenticated;
grant execute on function public.admin_get_host_snapshot_v2(text, uuid, text) to anon, authenticated;
grant execute on function public.host_open_buzzer_v2(uuid, text) to anon, authenticated;
grant execute on function public.host_close_buzzer_v2(uuid, text) to anon, authenticated;
grant execute on function public.host_reset_round_v2(uuid, text) to anon, authenticated;
grant execute on function public.host_next_round_v2(uuid, text) to anon, authenticated;
grant execute on function public.host_record_priority_outcome_v2(uuid, text, text) to anon, authenticated;
grant execute on function public.host_disqualify_participant_v2(uuid, uuid, boolean, text) to anon, authenticated;
grant execute on function public.admin_reset_test_mode_v2(text) to anon, authenticated;
