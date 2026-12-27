-- The speaker API. Edge Functions call the five speaker_* functions and nothing else.
--
-- Each takes the SHA-256 hash of the invitation token, never the token itself, and
-- returns either the speaker's session or {"error": "<code>"}. Errors are returned
-- instead of raised so that the rate-limit counters survive a refused request.
--
-- Lock order is always invitation, then slots by id. Any later function that touches
-- both must keep that order, or two speakers swapping dates could deadlock.

-- Counts one hit and reports whether the bucket is over its limit.
create function public.hit_rate_limit(p_bucket text, p_limit integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz := date_bin(p_window, now(), timestamptz '2000-01-01');
  v_hits integer;
begin
  insert into public.rate_limits as r (bucket, window_start)
  values (p_bucket, v_start)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;

  -- The first hit of a window pays for the cleanup, so no scheduled job is needed.
  if v_hits = 1 then
    delete from public.rate_limits where window_start < now() - interval '1 hour';
  end if;

  return v_hits > p_limit;
end
$$;

-- The working invitation for a token hash, locked, or no row. Unknown, expired and revoked
-- tokens all look the same to the caller. Nothing else stops a link from opening: not a
-- booking, a decline, a hold, the deadline or an archived series.
create function public.lock_invitation(p_token_hash bytea)
returns setof public.invitations
language sql
security definer
set search_path = ''
as $$
  select i.*
  from public.invitations i
  where i.token_hash = p_token_hash
    and i.revoked_at is null
    and now() < i.expires_at
  for update
$$;

-- True when the speaker may look but not act.
create function public.is_read_only(p_invitation public.invitations)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_invitation.status = 'on_hold'
    or s.archived_at is not null
    or coalesce(now() >= s.booking_deadline, false)
  from public.series s
  where s.id = p_invitation.series_id
$$;

-- Everything one speaker may see: public series text, date-level availability, their own
-- name and their own booking. Nothing here may describe another invitee, and the speaker's
-- email and institution stay on the server too.
create function public.speaker_view(p_invitation public.invitations)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'series', jsonb_build_object(
      'title', nullif(btrim(s.title), ''),
      'welcome', nullif(btrim(s.welcome), ''),
      'location', nullif(btrim(s.location), ''),
      'contact', nullif(btrim(s.contact), ''),
      'booking_deadline', s.booking_deadline,
      'timezone', s.timezone
    ),
    'invitee', jsonb_build_object('name', nullif(btrim(p.name), '')),
    -- A hold is the organizer's own note. The speaker only sees that the page is read-only.
    'invitation_status', case
      when p_invitation.status <> 'on_hold' then p_invitation.status
      else coalesce(
        (
          select b.status from public.bookings b
          where b.invitee_id = p.id
            and b.series_id = s.id
            and b.status in ('reserved', 'confirmed')
        ),
        'invited'
      )
    end,
    'read_only', public.is_read_only(p_invitation),
    'dates', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', sl.id,
            'date', sl.date,
            'status', case
              when sl.status = 'blocked' then 'unavailable'
              when exists (
                select 1 from public.bookings b
                where b.slot_id = sl.id and b.status in ('reserved', 'confirmed')
              ) then 'reserved'
              else 'available'
            end
          )
          order by sl.date
        ),
        '[]'::jsonb
      )
      from public.slots sl
      where sl.series_id = s.id
    ),
    'booking', (
      select jsonb_build_object('slot_id', b.slot_id, 'date', sl.date, 'status', b.status)
      from public.bookings b
      join public.slots sl on sl.id = b.slot_id
      where b.invitee_id = p.id
        and b.series_id = s.id
        and b.status in ('reserved', 'confirmed')
    ),
    'pending_request', (
      select jsonb_build_object('type', cr.type, 'preferred_date', sl.date)
      from public.change_requests cr
      join public.bookings b on b.id = cr.booking_id
      left join public.slots sl on sl.id = cr.preferred_slot_id
      where cr.invitee_id = p.id
        and cr.status = 'pending'
        and b.status in ('reserved', 'confirmed')
    )
  )
  from public.series s
  join public.invitees p on p.id = p_invitation.invitee_id
  where s.id = p_invitation.series_id
$$;

create function public.speaker_session(p_token_hash bytea, p_client_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  if public.hit_rate_limit('session:' || p_client_hash, 60, interval '1 minute') then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select * into v_inv from public.lock_invitation(p_token_hash);
  if not found then
    return jsonb_build_object('error', 'invalid_invitation');
  end if;

  return public.speaker_view(v_inv);
end
$$;

-- Shared start of every speaker write: validates the token, counts the attempt, then
-- refuses if the page is read-only. Unknown tokens are refused before counting so they
-- cannot fill the table.
create function public.begin_speaker_write(
  p_token_hash bytea,
  out invitation public.invitations,
  out error text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  select * into invitation from public.lock_invitation(p_token_hash);
  if not found then
    error := 'invalid_invitation';
  elsif public.hit_rate_limit('write:' || invitation.id, 10, interval '10 minutes') then
    error := 'rate_limited';
  elsif public.is_read_only(invitation) then
    error := 'booking_closed';
  end if;
end
$$;

create function public.speaker_book(p_token_hash bytea, p_slot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
  v_start record;
  v_slot public.slots;
  v_current public.bookings;
  v_booking_id uuid;
  v_constraint text;
begin
  v_start := public.begin_speaker_write(p_token_hash);
  if v_start.error is not null then
    return jsonb_build_object('error', v_start.error);
  end if;
  v_inv := v_start.invitation;

  select * into v_slot from public.slots
  where id = p_slot_id and series_id = v_inv.series_id
  for update;
  if not found then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  select * into v_current from public.bookings
  where invitee_id = v_inv.invitee_id
    and series_id = v_inv.series_id
    and status in ('reserved', 'confirmed');
  if found then
    -- A double click or a retried request: the speaker already has this date.
    if v_current.slot_id = p_slot_id then
      return public.speaker_view(v_inv);
    end if;
    return jsonb_build_object('error', case
      when v_current.status = 'confirmed' then 'change_requires_organizer'
      else 'already_booked'
    end);
  end if;

  if v_slot.status = 'blocked' then
    return jsonb_build_object('error', 'booking_closed');
  end if;

  begin
    insert into public.bookings (series_id, slot_id, invitee_id)
    values (v_inv.series_id, p_slot_id, v_inv.invitee_id)
    returning id into v_booking_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    return jsonb_build_object('error', case v_constraint
      when 'bookings_one_active_per_invitee' then 'already_booked'
      else 'slot_taken'
    end);
  end;

  -- Someone who declined may choose again, and then the reason they gave no longer applies.
  update public.invitations set status = 'reserved', declined_comment = null
  where id = v_inv.id
  returning * into v_inv;

  insert into public.audit_log (actor_invitee_id, action, entity_type, entity_id, metadata)
  values (
    v_inv.invitee_id, 'booking.reserved', 'booking', v_booking_id,
    jsonb_build_object('slot_id', p_slot_id)
  );

  return public.speaker_view(v_inv);
end
$$;

create function public.speaker_change_booking(p_token_hash bytea, p_slot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
  v_start record;
  v_slot public.slots;
  v_current public.bookings;
  v_booking_id uuid;
begin
  v_start := public.begin_speaker_write(p_token_hash);
  if v_start.error is not null then
    return jsonb_build_object('error', v_start.error);
  end if;
  v_inv := v_start.invitation;

  select * into v_current from public.bookings
  where invitee_id = v_inv.invitee_id
    and series_id = v_inv.series_id
    and status in ('reserved', 'confirmed');

  -- Lock the old and the new date together, in id order, so that two speakers swapping
  -- dates wait for each other instead of deadlocking.
  perform 1 from public.slots
  where id in (p_slot_id, v_current.slot_id)
  order by id
  for update;

  select * into v_slot from public.slots
  where id = p_slot_id and series_id = v_inv.series_id;
  if not found then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  -- The organizer may have confirmed or cancelled while this waited for the lock.
  select * into v_current from public.bookings
  where invitee_id = v_inv.invitee_id
    and series_id = v_inv.series_id
    and status in ('reserved', 'confirmed')
  for update;
  if not found then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  if v_current.slot_id = p_slot_id then
    return public.speaker_view(v_inv);
  end if;
  if v_current.status = 'confirmed' then
    return jsonb_build_object('error', 'change_requires_organizer');
  end if;
  if v_slot.status = 'blocked' then
    return jsonb_build_object('error', 'booking_closed');
  end if;

  -- The handler undoes the cancellation too, so a lost race keeps the old date.
  begin
    update public.bookings set status = 'cancelled', cancelled_at = now()
    where id = v_current.id;

    insert into public.bookings (series_id, slot_id, invitee_id)
    values (v_inv.series_id, p_slot_id, v_inv.invitee_id)
    returning id into v_booking_id;
  exception when unique_violation then
    return jsonb_build_object('error', 'slot_taken');
  end;

  insert into public.audit_log (actor_invitee_id, action, entity_type, entity_id, metadata)
  values (
    v_inv.invitee_id, 'booking.changed', 'booking', v_booking_id,
    jsonb_build_object('from_slot_id', v_current.slot_id, 'to_slot_id', p_slot_id)
  );

  return public.speaker_view(v_inv);
end
$$;

create function public.speaker_decline(p_token_hash bytea, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
  v_start record;
  v_current public.bookings;
begin
  v_start := public.begin_speaker_write(p_token_hash);
  if v_start.error is not null then
    return jsonb_build_object('error', v_start.error);
  end if;
  v_inv := v_start.invitation;

  if v_inv.status = 'declined' then
    return public.speaker_view(v_inv);
  end if;

  select * into v_current from public.bookings
  where invitee_id = v_inv.invitee_id
    and series_id = v_inv.series_id
    and status in ('reserved', 'confirmed')
  for update;

  if v_current.status = 'confirmed' then
    return jsonb_build_object('error', 'change_requires_organizer');
  end if;

  if v_current.id is not null then
    update public.bookings set status = 'cancelled', cancelled_at = now()
    where id = v_current.id;
  end if;

  update public.invitations
  set status = 'declined', declined_comment = nullif(btrim(p_comment), '')
  where id = v_inv.id
  returning * into v_inv;

  insert into public.audit_log (actor_invitee_id, action, entity_type, entity_id, metadata)
  values (
    v_inv.invitee_id, 'invitation.declined', 'invitation', v_inv.id,
    jsonb_strip_nulls(jsonb_build_object('released_slot_id', v_current.slot_id))
  );

  return public.speaker_view(v_inv);
end
$$;

-- Once a visit is confirmed the speaker can only ask. The booking and its date stay as they
-- are until the organizer acts on the request.
create function public.speaker_request_change(
  p_token_hash bytea,
  p_type text,
  p_message text,
  p_preferred_slot_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
  v_start record;
  v_current public.bookings;
  v_request_id uuid;
begin
  v_start := public.begin_speaker_write(p_token_hash);
  if v_start.error is not null then
    return jsonb_build_object('error', v_start.error);
  end if;
  v_inv := v_start.invitation;

  select * into v_current from public.bookings
  where invitee_id = v_inv.invitee_id
    and series_id = v_inv.series_id
    and status = 'confirmed'
  for update;
  if not found then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  if p_preferred_slot_id is not null and (
    p_type <> 'change'
    or p_preferred_slot_id = v_current.slot_id
    or not exists (
      select 1 from public.slots
      where id = p_preferred_slot_id and series_id = v_inv.series_id and status = 'open'
    )
  ) then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  -- One request waits at a time, so a double click changes nothing.
  insert into public.change_requests (booking_id, invitee_id, type, message, preferred_slot_id)
  values (
    v_current.id, v_inv.invitee_id, p_type, nullif(btrim(p_message), ''), p_preferred_slot_id
  )
  on conflict (booking_id) where status = 'pending' do nothing
  returning id into v_request_id;

  if v_request_id is not null then
    insert into public.audit_log (actor_invitee_id, action, entity_type, entity_id, metadata)
    values (
      v_inv.invitee_id, 'change_request.created', 'change_request', v_request_id,
      jsonb_build_object('type', p_type)
    );
  end if;

  return public.speaker_view(v_inv);
end
$$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'hit_rate_limit', 'lock_invitation', 'is_read_only', 'speaker_view',
        'begin_speaker_write', 'speaker_session', 'speaker_book',
        'speaker_change_booking', 'speaker_decline', 'speaker_request_change'
      )
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated, service_role', f
    );
  end loop;
end
$$;

grant execute on function
  public.speaker_session(bytea, text),
  public.speaker_book(bytea, uuid),
  public.speaker_change_booking(bytea, uuid),
  public.speaker_decline(bytea, text),
  public.speaker_request_change(bytea, text, text, uuid)
to service_role;
