-- The organizer API. The admin Edge Function calls admin_read and admin_write and nothing
-- else, after it has verified the caller's session with Supabase Auth.
--
-- Both check the admins table before anything else, so authorization lives in one place.
-- The functions behind them take the organizer's row and the request's arguments. They
-- refuse a request with admin_fail, which undoes whatever they had already changed.
--
-- Organizer writes take turns (one advisory lock), so they can only race with speakers.
-- For that the speaker functions' lock order applies here too: invitations by id, then
-- slots by id, then the booking.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function public.admin_fail(p_code text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = 'SU001', message = p_code;
end
$$;

-- An optional text argument, trimmed, with blank as NULL.
create function public.admin_text(p_args jsonb, p_key text, p_max integer)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_text text := nullif(btrim(p_args ->> p_key, E' \t\r\n'), '');
begin
  if jsonb_typeof(p_args -> p_key) not in ('string', 'null') or length(v_text) > p_max then
    perform public.admin_fail('invalid_request');
  end if;
  return v_text;
end
$$;

-- A required calendar date. The range catches mistyped years.
create function public.admin_date(p_args jsonb, p_key text)
returns date
language plpgsql
set search_path = ''
as $$
declare
  v_date date := (p_args ->> p_key)::date;
begin
  if v_date is null or v_date not between date '2000-01-01' and date '2100-12-31' then
    perform public.admin_fail('invalid_request');
  end if;
  return v_date;
end
$$;

-- Metadata holds ids, dates and field names, and organizers' own emails. It never holds a
-- speaker's name or email, a token, a hash or a link, so removing someone's details leaves
-- nothing about them behind in the log.
create function public.admin_audit(
  p_admin public.admins,
  p_series_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (
    actor_admin_id, actor_admin_email, series_id, action, entity_type, entity_id, metadata
  )
  values (
    p_admin.id, p_admin.email, p_series_id, p_action, p_entity_type, p_entity_id,
    jsonb_strip_nulls(p_metadata)
  )
$$;

create function public.admin_series(p_args jsonb)
returns public.series
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series;
begin
  select * into v_series from public.series where id = (p_args ->> 'series_id')::uuid;
  if not found then
    perform public.admin_fail('not_found');
  end if;
  return v_series;
end
$$;

create function public.admin_invitee(p_args jsonb)
returns public.invitees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees;
begin
  select * into v_invitee from public.invitees
  where id = (p_args ->> 'invitee_id')::uuid and removed_at is null;
  if not found then
    perform public.admin_fail('not_found');
  end if;
  return v_invitee;
end
$$;

-- The invitee's current invitation, locked. It has no token while they are on hold without
-- a link. All fields are NULL when there is none.
create function public.admin_lock_invitation(p_invitee_id uuid)
returns public.invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  select * into v_inv from public.invitations
  where invitee_id = p_invitee_id and revoked_at is null
  for update;
  return v_inv;
end
$$;

-- An active booking, locked along with everything a change to it can touch.
create function public.admin_lock_booking(
  p_booking_id uuid,
  p_other_invitee_id uuid default null,
  p_other_slot_id uuid default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then
    perform public.admin_fail('not_found');
  end if;

  perform 1 from public.invitations
  where invitee_id in (v_booking.invitee_id, p_other_invitee_id) and revoked_at is null
  order by id for update;
  perform 1 from public.slots
  where id in (v_booking.slot_id, p_other_slot_id)
  order by id for update;

  -- The speaker may have switched or declined since the organizer's page was loaded.
  select * into v_booking from public.bookings
  where id = p_booking_id and status in ('reserved', 'confirmed')
  for update;
  if not found then
    perform public.admin_fail('booking_changed');
  end if;
  return v_booking;
end
$$;

-- Brings the invitation in line with the booking. p_idle says what someone without a
-- booking becomes; without it a decline stands.
create function public.admin_sync_invitation(p_invitee_id uuid, p_idle text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations := public.admin_lock_invitation(p_invitee_id);
  v_status text;
begin
  select status into v_status from public.bookings
  where invitee_id = p_invitee_id and status in ('reserved', 'confirmed');

  v_status := coalesce(
    v_status,
    p_idle,
    case when 'declined' in (v_inv.status, v_inv.status_before_hold) then 'declined' end,
    'invited'
  );

  update public.invitations
  set status = case
        when status = 'on_hold' then 'on_hold'
        when token_hash is null then 'not_invited'
        else v_status
      end,
      status_before_hold = case when status = 'on_hold' then v_status end,
      declined_comment = case when v_status = 'declined' then declined_comment end
  where id = v_inv.id;
end
$$;

create function public.admin_book(p_series_id uuid, p_slot_id uuid, p_invitee_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.slots;
  v_booking_id uuid;
  v_constraint text;
begin
  select * into v_slot from public.slots
  where id = p_slot_id and series_id = p_series_id
  for update;
  if not found then
    perform public.admin_fail('not_found');
  elsif v_slot.status = 'blocked' then
    perform public.admin_fail('slot_blocked');
  end if;

  begin
    insert into public.bookings (series_id, slot_id, invitee_id)
    values (p_series_id, p_slot_id, p_invitee_id)
    returning id into v_booking_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    perform public.admin_fail(case v_constraint
      when 'bookings_one_active_per_invitee' then 'already_booked'
      else 'slot_taken'
    end);
  end;
  return v_booking_id;
end
$$;

create function public.admin_release(p_booking_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bookings set status = 'cancelled', cancelled_at = now()
  where id = p_booking_id;
  update public.change_requests set status = 'closed', resolved_at = now()
  where booking_id = p_booking_id and status = 'pending';
$$;

-- ---------------------------------------------------------------------------
-- What the dashboard shows
-- ---------------------------------------------------------------------------

-- Every write answers with this, so the page never has to guess what changed. It says
-- whether a link can be copied, but the encrypted copy itself is not part of it.
create function public.admin_dashboard_view(p_admin public.admins, p_series_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'organizer', jsonb_build_object('id', p_admin.id, 'email', p_admin.email),
    'all_series', (
      select jsonb_agg(
        jsonb_build_object(
          'id', x.id,
          'title', nullif(btrim(x.title), ''),
          'archived', x.archived_at is not null,
          'first_date', (select min(date) from public.slots where series_id = x.id),
          'last_date', (select max(date) from public.slots where series_id = x.id)
        )
        order by x.archived_at is not null, x.created_at desc
      )
      from public.series x
    ),
    'series', jsonb_build_object(
      'id', s.id,
      'title', nullif(btrim(s.title), ''),
      'welcome', nullif(btrim(s.welcome), ''),
      'location', nullif(btrim(s.location), ''),
      'contact', nullif(btrim(s.contact), ''),
      'booking_deadline', s.booking_deadline,
      -- The same moment as a wall clock shows it in the series' zone, for the form.
      'deadline_local',
        to_char(s.booking_deadline at time zone s.timezone, 'YYYY-MM-DD"T"HH24:MI'),
      'timezone', s.timezone,
      'archived_at', s.archived_at
    ),
    'slots', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', sl.id,
            'date', sl.date,
            'status', sl.status,
            'booking', case when b.id is not null then jsonb_build_object(
              'id', b.id,
              'status', b.status,
              'invitee_id', b.invitee_id,
              'name', p.name,
              'institution', p.institution,
              'reserved_at', b.created_at
            ) end
          )
          order by sl.date
        ),
        '[]'::jsonb
      )
      from public.slots sl
      left join public.bookings b
        on b.slot_id = sl.id and b.status in ('reserved', 'confirmed')
      left join public.invitees p on p.id = b.invitee_id
      where sl.series_id = s.id
    ),
    'invitees', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'institution', p.institution,
            'email', p.email,
            'recommending_faculty', p.recommending_faculty,
            'nomination_rank', p.nomination_rank,
            'invitation_priority', p.invitation_priority,
            'status', case
              when i.status = 'on_hold' then 'on_hold'
              else coalesce(b.status, i.status, 'not_invited')
            end,
            'declined_comment', i.declined_comment,
            'date', bs.date,
            'link', case when i.token_hash is not null then jsonb_build_object(
              'expires_at', i.expires_at,
              -- The last day the link works, in the series' own zone.
              'expires_on',
                ((i.expires_at - interval '1 second') at time zone s.timezone)::date,
              'expired', i.expires_at <= now(),
              'can_copy', i.token_cipher is not null
            ) end
          )
          order by p.invitation_priority nulls last, p.name, p.id
        ),
        '[]'::jsonb
      )
      from public.invitees p
      left join public.invitations i on i.invitee_id = p.id and i.revoked_at is null
      left join public.bookings b
        on b.invitee_id = p.id and b.status in ('reserved', 'confirmed')
      left join public.slots bs on bs.id = b.slot_id
      where p.series_id = s.id and p.removed_at is null
    ),
    'requests', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', cr.id,
            'type', cr.type,
            'message', cr.message,
            'created_at', cr.created_at,
            'name', p.name,
            'date', sl.date,
            'preferred_slot_id', cr.preferred_slot_id,
            'preferred_date', ps.date
          )
          order by cr.created_at
        ),
        '[]'::jsonb
      )
      from public.change_requests cr
      join public.bookings b on b.id = cr.booking_id and b.status in ('reserved', 'confirmed')
      join public.slots sl on sl.id = b.slot_id
      join public.invitees p on p.id = cr.invitee_id
      left join public.slots ps on ps.id = cr.preferred_slot_id
      where b.series_id = s.id and cr.status = 'pending'
    )
  )
  from public.series s
  where s.id = p_series_id
$$;

-- Opens the series asked for, or the newest one that is not archived.
create function public.admin_dashboard(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series_id uuid;
begin
  if p_args ->> 'series_id' is not null then
    v_series_id := (public.admin_series(p_args)).id;
  else
    select id into v_series_id from public.series
    order by archived_at is not null, created_at desc limit 1;
    if not found then
      perform public.admin_fail('not_found');
    end if;
  end if;
  return public.admin_dashboard_view(p_admin, v_series_id);
end
$$;

create function public.admin_activity(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
  v_before bigint := (p_args ->> 'before')::bigint;
begin
  return jsonb_build_object('entries', (
    select coalesce(jsonb_agg(to_jsonb(e) order by e.id desc), '[]'::jsonb)
    from (
      select
        a.id,
        a.created_at,
        a.action,
        a.actor_admin_email as organizer,
        actor.name as speaker,
        -- Who or what it was about, as it is called today.
        coalesce(subject.name, booked.name, asked.name) as person,
        coalesce(slot.date, booked_slot.date, (a.metadata ->> 'date')::date) as date,
        a.metadata
      from public.audit_log a
      left join public.invitees actor on actor.id = a.actor_invitee_id
      left join public.invitees subject on a.entity_type = 'invitee' and subject.id = a.entity_id
      left join public.slots slot on a.entity_type = 'slot' and slot.id = a.entity_id
      left join public.bookings b on a.entity_type = 'booking' and b.id = a.entity_id
      left join public.invitees booked on booked.id = b.invitee_id
      left join public.slots booked_slot on booked_slot.id = b.slot_id
      left join public.change_requests cr
        on a.entity_type = 'change_request' and cr.id = a.entity_id
      left join public.invitees asked on asked.id = cr.invitee_id
      -- Changes to who is an organizer belong to every series.
      where (a.series_id = v_series.id or a.entity_type = 'admin')
        and (v_before is null or a.id < v_before)
      order by a.id desc
      limit 100
    ) e
  ));
end
$$;

create function public.admin_organizers(p_admin public.admins, p_args jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('organizers', jsonb_agg(
    jsonb_build_object('id', id, 'email', email, 'is_you', id = p_admin.id) order by email
  ))
  from public.admins
$$;

-- ---------------------------------------------------------------------------
-- Series
-- ---------------------------------------------------------------------------

-- Creates a series when no series_id is given. Every text field may be empty.
create function public.admin_save_series(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series;
  v_zone text := coalesce(public.admin_text(p_args, 'timezone', 64), 'America/New_York');
  v_is_new boolean := p_args ->> 'series_id' is null;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_zone) then
    perform public.admin_fail('invalid_request');
  end if;

  if v_is_new then
    insert into public.series default values returning * into v_series;
  else
    v_series := public.admin_series(p_args);
  end if;

  update public.series
  set title = public.admin_text(p_args, 'title', 200),
      welcome = public.admin_text(p_args, 'welcome', 2000),
      location = public.admin_text(p_args, 'location', 500),
      contact = public.admin_text(p_args, 'contact', 200),
      booking_deadline =
        public.admin_text(p_args, 'deadline_local', 16)::timestamp at time zone v_zone,
      timezone = v_zone
  where id = v_series.id;

  -- A different zone can move the end of the last date past a link's expiry.
  update public.invitations
  set expires_at = greatest(expires_at, public.series_last_date_ends(v_series.id))
  where series_id = v_series.id and revoked_at is null and expires_at > now();

  perform public.admin_audit(
    p_admin, v_series.id, case when v_is_new then 'series.created' else 'series.updated' end,
    'series', v_series.id
  );
  return public.admin_dashboard_view(p_admin, v_series.id);
end
$$;

create function public.admin_archive_series(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
  v_archive boolean := (p_args ->> 'archived')::boolean;
begin
  if v_archive is null then
    perform public.admin_fail('invalid_request');
  end if;
  update public.series
  set archived_at = case when v_archive then coalesce(archived_at, now()) end
  where id = v_series.id;
  perform public.admin_audit(
    p_admin, v_series.id, case when v_archive then 'series.archived' else 'series.reopened' end,
    'series', v_series.id
  );
  return public.admin_dashboard_view(p_admin, v_series.id);
end
$$;

-- ---------------------------------------------------------------------------
-- Dates
-- ---------------------------------------------------------------------------

-- A new last date extends the series' links (see slots_extend_invitations), so the
-- invitations are locked before the slot is written.
create function public.admin_lock_series_invitations(p_series_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.invitations
  where series_id = p_series_id and revoked_at is null
  order by id for update;
end
$$;

create function public.admin_add_slot(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
  v_slot_id uuid;
begin
  perform public.admin_lock_series_invitations(v_series.id);
  begin
    insert into public.slots (series_id, date)
    values (v_series.id, public.admin_date(p_args, 'date'))
    returning id into v_slot_id;
  exception when unique_violation then
    perform public.admin_fail('date_exists');
  end;
  perform public.admin_audit(p_admin, v_series.id, 'slot.added', 'slot', v_slot_id);
  return public.admin_dashboard_view(p_admin, v_series.id);
end
$$;

create function public.admin_slot(p_args jsonb)
returns public.slots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.slots;
begin
  select * into v_slot from public.slots where id = (p_args ->> 'slot_id')::uuid;
  if not found then
    perform public.admin_fail('not_found');
  end if;
  perform public.admin_lock_series_invitations(v_slot.series_id);
  select * into v_slot from public.slots where id = v_slot.id for update;
  return v_slot;
end
$$;

create function public.admin_move_slot(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.slots := public.admin_slot(p_args);
begin
  begin
    update public.slots set date = public.admin_date(p_args, 'date') where id = v_slot.id;
  exception when unique_violation then
    perform public.admin_fail('date_exists');
  end;
  perform public.admin_audit(
    p_admin, v_slot.series_id, 'slot.moved', 'slot', v_slot.id,
    jsonb_build_object('from_date', v_slot.date)
  );
  return public.admin_dashboard_view(p_admin, v_slot.series_id);
end
$$;

-- Blocking keeps the booking on that date, if there is one, and stops new ones.
create function public.admin_block_slot(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.slots := public.admin_slot(p_args);
  v_block boolean := (p_args ->> 'blocked')::boolean;
begin
  if v_block is null then
    perform public.admin_fail('invalid_request');
  end if;
  update public.slots set status = case when v_block then 'blocked' else 'open' end
  where id = v_slot.id;
  perform public.admin_audit(
    p_admin, v_slot.series_id, case when v_block then 'slot.blocked' else 'slot.reopened' end,
    'slot', v_slot.id
  );
  return public.admin_dashboard_view(p_admin, v_slot.series_id);
end
$$;

create function public.admin_remove_slot(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot public.slots := public.admin_slot(p_args);
begin
  if exists (
    select 1 from public.bookings
    where slot_id = v_slot.id and status in ('reserved', 'confirmed')
  ) then
    perform public.admin_fail('slot_has_booking');
  end if;
  -- Only cancelled bookings are left. The log keeps that they happened.
  delete from public.bookings where slot_id = v_slot.id;
  delete from public.slots where id = v_slot.id;
  perform public.admin_audit(
    p_admin, v_slot.series_id, 'slot.removed', 'slot', v_slot.id,
    jsonb_build_object('date', v_slot.date)
  );
  return public.admin_dashboard_view(p_admin, v_slot.series_id);
end
$$;

-- ---------------------------------------------------------------------------
-- Invitees
-- ---------------------------------------------------------------------------

-- The row as it would be with these fields applied. A field that is not given keeps its
-- value, so a spreadsheet without an optional column cannot wipe that column.
create function public.admin_apply_fields(p_invitee public.invitees, p_fields jsonb)
returns public.invitees
language plpgsql
set search_path = ''
as $$
declare
  v public.invitees := p_invitee;
begin
  if p_fields ? 'name' then v.name := public.admin_text(p_fields, 'name', 200); end if;
  if p_fields ? 'institution' then
    v.institution := public.admin_text(p_fields, 'institution', 200);
  end if;
  if p_fields ? 'email' then v.email := public.admin_text(p_fields, 'email', 254); end if;
  if p_fields ? 'recommending_faculty' then
    v.recommending_faculty := public.admin_text(p_fields, 'recommending_faculty', 200);
  end if;
  if p_fields ? 'nomination_rank' then
    v.nomination_rank := (p_fields ->> 'nomination_rank')::integer;
  end if;
  if p_fields ? 'invitation_priority' then
    v.invitation_priority := (p_fields ->> 'invitation_priority')::integer;
  end if;
  if v.name is null or v.institution is null or v.email is null
    or v.email !~ '^[^\s@,;<>]+@[^\s@,;<>]+$'
  then
    perform public.admin_fail('invalid_request');
  end if;
  return v;
end
$$;

create function public.admin_changed_fields(p_old public.invitees, p_new public.invitees)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(n.key order by n.key), '[]'::jsonb)
  from jsonb_each(to_jsonb(p_new)) n
  where n.value is distinct from to_jsonb(p_old) -> n.key
$$;

create function public.admin_write_invitee(p_invitee public.invitees)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_invitee.id;
begin
  if v_id is null then
    insert into public.invitees (
      series_id, name, institution, email,
      recommending_faculty, nomination_rank, invitation_priority
    )
    values (
      p_invitee.series_id, p_invitee.name, p_invitee.institution, p_invitee.email,
      p_invitee.recommending_faculty, p_invitee.nomination_rank, p_invitee.invitation_priority
    )
    returning id into v_id;
  else
    update public.invitees
    set name = p_invitee.name,
        institution = p_invitee.institution,
        email = p_invitee.email,
        recommending_faculty = p_invitee.recommending_faculty,
        nomination_rank = p_invitee.nomination_rank,
        invitation_priority = p_invitee.invitation_priority,
        updated_at = now()
    where id = v_id;
  end if;
  return v_id;
exception when unique_violation then
  perform public.admin_fail('duplicate_email');
end
$$;

create function public.admin_save_invitee(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.invitees;
  v_new public.invitees;
  v_id uuid;
begin
  if p_args ->> 'invitee_id' is not null then
    v_old := public.admin_invitee(p_args);
  else
    v_old.series_id := (public.admin_series(p_args)).id;
  end if;
  v_new := public.admin_apply_fields(v_old, p_args -> 'fields');
  v_id := public.admin_write_invitee(v_new);

  perform public.admin_audit(
    p_admin, v_old.series_id,
    case when v_old.id is null then 'invitee.added' else 'invitee.updated' end,
    'invitee', v_id,
    case when v_old.id is null then '{}'::jsonb
      else jsonb_build_object('fields', public.admin_changed_fields(v_old, v_new))
    end
  );
  return public.admin_dashboard_view(p_admin, v_old.series_id);
end
$$;

-- Matches rows to people by email. Nothing is written unless p_commit is true, and then
-- either every row is or, after any failure, none.
create function public.admin_import(p_admin public.admins, p_args jsonb, p_commit boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
  v_rows jsonb := p_args -> 'rows';
  v_row jsonb;
  v_old public.invitees;
  v_new public.invitees;
  v_result jsonb := '[]'::jsonb;
  v_added integer := 0;
begin
  if jsonb_typeof(v_rows) is distinct from 'array' or jsonb_array_length(v_rows) > 500 then
    perform public.admin_fail('invalid_request');
  end if;
  if (select count(*) <> count(distinct lower(r ->> 'email')) from jsonb_array_elements(v_rows) r)
  then
    perform public.admin_fail('import_has_errors');
  end if;

  for v_row in select r from jsonb_array_elements(v_rows) r loop
    v_old := null;
    select * into v_old from public.invitees
    where series_id = v_series.id and lower(email) = lower(v_row ->> 'email');
    if not found then
      v_old.series_id := v_series.id;
      v_added := v_added + 1;
    else
      -- The email only finds the person. Its spelling here is not an edit.
      v_row := v_row - 'email';
    end if;

    v_new := public.admin_apply_fields(v_old, v_row);
    v_result := v_result || jsonb_build_object(
      'result', case when v_old.id is null then 'new' else 'update' end,
      'changes', case when v_old.id is null then '[]'::jsonb
        else public.admin_changed_fields(v_old, v_new)
      end
    );
    if p_commit then
      perform public.admin_write_invitee(v_new);
    end if;
  end loop;

  if not p_commit then
    return jsonb_build_object('rows', v_result);
  end if;

  perform public.admin_audit(
    p_admin, v_series.id, 'invitees.imported', 'series', v_series.id,
    jsonb_build_object('added', v_added, 'updated', jsonb_array_length(v_rows) - v_added)
  );
  return public.admin_dashboard_view(p_admin, v_series.id);
end
$$;

-- Deletes someone's personal details and ends their link. The row itself goes too, unless
-- a booking still needs it for the history of that date.
create function public.admin_remove_invitee(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
  v_keeps_history boolean;
begin
  update public.invitations
  set revoked_at = now(), token_cipher = null
  where id = v_inv.id;

  v_keeps_history := exists (select 1 from public.bookings where invitee_id = v_invitee.id);
  if v_keeps_history then
    update public.invitations set declined_comment = null where invitee_id = v_invitee.id;
    update public.change_requests
    set message = null,
        status = case when status = 'pending' then 'closed' else status end,
        resolved_at = coalesce(resolved_at, now())
    where invitee_id = v_invitee.id;
    update public.invitees
    set name = null, institution = null, email = null, recommending_faculty = null,
        nomination_rank = null, invitation_priority = null,
        removed_at = now(), updated_at = now()
    where id = v_invitee.id;
  else
    delete from public.invitees where id = v_invitee.id;
  end if;

  perform public.admin_audit(
    p_admin, v_invitee.series_id, 'invitee.removed', 'invitee', v_invitee.id
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

create function public.admin_set_hold(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
  v_hold boolean := (p_args ->> 'on_hold')::boolean;
begin
  if v_hold is null then
    perform public.admin_fail('invalid_request');
  end if;

  if v_hold and v_inv.id is null then
    insert into public.invitations (series_id, invitee_id, status)
    values (v_invitee.series_id, v_invitee.id, 'on_hold');
  elsif v_hold and v_inv.status <> 'on_hold' then
    update public.invitations
    set status = 'on_hold', status_before_hold = nullif(status, 'not_invited')
    where id = v_inv.id;
  elsif not v_hold and v_inv.status = 'on_hold' then
    update public.invitations
    set status = case
          when token_hash is null then 'not_invited'
          else coalesce(status_before_hold, 'invited')
        end,
        status_before_hold = null
    where id = v_inv.id;
  end if;
  perform public.admin_sync_invitation(v_invitee.id);

  perform public.admin_audit(
    p_admin, v_invitee.series_id, case when v_hold then 'invitee.held' else 'invitee.unheld' end,
    'invitee', v_invitee.id
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

-- ---------------------------------------------------------------------------
-- Personal links
-- ---------------------------------------------------------------------------

-- Stores a new link. The Edge Function makes the token and passes only its hash and its
-- encrypted copy. Replacing ends the old link and leaves the booking as it is.
create function public.admin_issue_link(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
  v_replace boolean := coalesce((p_args ->> 'replace')::boolean, false);
begin
  if v_replace and v_inv.token_hash is null then
    perform public.admin_fail('no_link');
  elsif not v_replace and v_inv.token_hash is not null then
    perform public.admin_fail('link_exists');
  end if;

  if v_inv.token_hash is null then
    delete from public.invitations where id = v_inv.id;
  else
    update public.invitations set revoked_at = now(), token_cipher = null where id = v_inv.id;
  end if;

  insert into public.invitations (
    series_id, invitee_id, token_hash, token_cipher,
    status, status_before_hold, declined_comment
  )
  values (
    v_invitee.series_id, v_invitee.id,
    decode(p_args ->> 'token_hash', 'hex'), decode(p_args ->> 'token_cipher', 'hex'),
    case when v_inv.status in ('on_hold', 'declined') then v_inv.status else 'invited' end,
    v_inv.status_before_hold, v_inv.declined_comment
  );
  perform public.admin_sync_invitation(v_invitee.id);

  perform public.admin_audit(
    p_admin, v_invitee.series_id, case when v_replace then 'link.replaced' else 'link.created' end,
    'invitee', v_invitee.id
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

-- Hands the encrypted copy to the Edge Function, which holds the key. The entry in the log
-- is written in the same transaction, so no link is ever shown without one.
create function public.admin_reveal_link(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
begin
  if v_inv.token_hash is null then
    perform public.admin_fail('no_link');
  elsif v_inv.token_cipher is null then
    perform public.admin_fail('link_not_stored');
  end if;
  perform public.admin_audit(
    p_admin, v_invitee.series_id, 'link.revealed', 'invitee', v_invitee.id
  );
  return jsonb_build_object(
    'token_hash', encode(v_inv.token_hash, 'hex'),
    'token_cipher', encode(v_inv.token_cipher, 'hex')
  );
end
$$;

create function public.admin_revoke_link(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
begin
  if v_inv.token_hash is null then
    perform public.admin_fail('no_link');
  end if;
  update public.invitations set revoked_at = now(), token_cipher = null where id = v_inv.id;
  -- Someone on hold stays on hold without a link.
  if v_inv.status = 'on_hold' then
    insert into public.invitations (series_id, invitee_id, status)
    values (v_invitee.series_id, v_invitee.id, 'on_hold');
    perform public.admin_sync_invitation(v_invitee.id);
  end if;
  perform public.admin_audit(
    p_admin, v_invitee.series_id, 'link.revoked', 'invitee', v_invitee.id
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

-- The link works through the end of the given day in the series' own zone.
create function public.admin_set_expiry(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_inv public.invitations := public.admin_lock_invitation(v_invitee.id);
  v_expires_at timestamptz;
begin
  if v_inv.token_hash is null then
    perform public.admin_fail('no_link');
  end if;
  select (public.admin_date(p_args, 'expires_on') + 1)::timestamp at time zone timezone
  into v_expires_at
  from public.series where id = v_invitee.series_id;

  -- GREATEST skips the NULL a series without dates gives.
  if v_expires_at < greatest(now(), public.series_last_date_ends(v_invitee.series_id)) then
    perform public.admin_fail('expiry_too_early');
  end if;
  update public.invitations set expires_at = v_expires_at where id = v_inv.id;
  perform public.admin_audit(
    p_admin, v_invitee.series_id, 'link.expiry_changed', 'invitee', v_invitee.id,
    jsonb_build_object('expires_on', p_args ->> 'expires_on')
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

-- ---------------------------------------------------------------------------
-- Bookings and requests
-- ---------------------------------------------------------------------------

create function public.admin_reserve(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitee public.invitees := public.admin_invitee(p_args);
  v_booking_id uuid;
begin
  perform public.admin_lock_invitation(v_invitee.id);
  v_booking_id := public.admin_book(
    v_invitee.series_id, (p_args ->> 'slot_id')::uuid, v_invitee.id
  );
  perform public.admin_sync_invitation(v_invitee.id);
  perform public.admin_audit(
    p_admin, v_invitee.series_id, 'booking.reserved', 'booking', v_booking_id
  );
  return public.admin_dashboard_view(p_admin, v_invitee.series_id);
end
$$;

create function public.admin_confirm(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings := public.admin_lock_booking((p_args ->> 'booking_id')::uuid);
begin
  -- A second click finds it confirmed already.
  if v_booking.status = 'reserved' then
    update public.bookings set status = 'confirmed', confirmed_at = now()
    where id = v_booking.id;
    perform public.admin_sync_invitation(v_booking.invitee_id);
    perform public.admin_audit(
      p_admin, v_booking.series_id, 'booking.confirmed', 'booking', v_booking.id
    );
  end if;
  return public.admin_dashboard_view(p_admin, v_booking.series_id);
end
$$;

create function public.admin_cancel(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings := public.admin_lock_booking((p_args ->> 'booking_id')::uuid);
begin
  perform public.admin_release(v_booking.id);
  perform public.admin_sync_invitation(v_booking.invitee_id, 'invited');
  perform public.admin_audit(
    p_admin, v_booking.series_id, 'booking.cancelled', 'booking', v_booking.id
  );
  return public.admin_dashboard_view(p_admin, v_booking.series_id);
end
$$;

-- Gives the date to someone else. If that fails, the current speaker keeps it.
create function public.admin_reassign(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.invitees := public.admin_invitee(p_args);
  v_previous text := p_args ->> 'previous_becomes';
  v_booking public.bookings :=
    public.admin_lock_booking((p_args ->> 'booking_id')::uuid, v_target.id);
  v_new_id uuid;
begin
  if v_previous is null or v_previous not in ('invited', 'declined')
    or v_target.series_id <> v_booking.series_id
    or v_target.id = v_booking.invitee_id
  then
    perform public.admin_fail('invalid_request');
  end if;
  perform public.admin_release(v_booking.id);
  v_new_id := public.admin_book(v_booking.series_id, v_booking.slot_id, v_target.id);
  perform public.admin_sync_invitation(v_booking.invitee_id, v_previous);
  perform public.admin_sync_invitation(v_target.id);
  perform public.admin_audit(
    p_admin, v_booking.series_id, 'booking.reassigned', 'booking', v_new_id,
    jsonb_build_object('from_invitee_id', v_booking.invitee_id)
  );
  return public.admin_dashboard_view(p_admin, v_booking.series_id);
end
$$;

-- Approving a change books the new date as reserved, for the organizer to confirm. It takes
-- the date the speaker asked for unless the organizer picks another.
create function public.admin_resolve_request(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_approve boolean := (p_args ->> 'approve')::boolean;
  v_request public.change_requests;
  v_slot_id uuid;
  v_booking public.bookings;
begin
  select * into v_request from public.change_requests
  where id = (p_args ->> 'request_id')::uuid;
  if not found then
    perform public.admin_fail('not_found');
  end if;
  v_slot_id := coalesce((p_args ->> 'slot_id')::uuid, v_request.preferred_slot_id);
  v_booking := public.admin_lock_booking(v_request.booking_id, null, v_slot_id);

  select * into v_request from public.change_requests where id = v_request.id for update;
  if v_request.status <> 'pending' then
    perform public.admin_fail('booking_changed');
  elsif v_approve is null
    or (v_approve and v_request.type = 'change'
        and (v_slot_id is null or v_slot_id = v_booking.slot_id))
  then
    perform public.admin_fail('invalid_request');
  end if;

  update public.change_requests
  set status = case when v_approve then 'approved' else 'denied' end, resolved_at = now()
  where id = v_request.id;

  if v_approve then
    perform public.admin_release(v_booking.id);
    if v_request.type = 'change' then
      perform public.admin_book(v_booking.series_id, v_slot_id, v_booking.invitee_id);
    end if;
    perform public.admin_sync_invitation(
      v_booking.invitee_id, case when v_request.type = 'decline' then 'declined' end
    );
  end if;

  perform public.admin_audit(
    p_admin, v_booking.series_id,
    case when v_approve then 'change_request.approved' else 'change_request.denied' end,
    'change_request', v_request.id, jsonb_build_object('type', v_request.type)
  );
  return public.admin_dashboard_view(p_admin, v_booking.series_id);
end
$$;

-- ---------------------------------------------------------------------------
-- Export, log and organizers
-- ---------------------------------------------------------------------------

-- One row per date, then one per invitee without a date.
create function public.admin_export(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
  v_view jsonb := public.admin_dashboard_view(p_admin, v_series.id);
begin
  perform public.admin_audit(p_admin, v_series.id, 'records.exported', 'series', v_series.id);
  return jsonb_build_object('rows', (
    select coalesce(jsonb_agg(to_jsonb(r) - 'position' order by r.position, r.date), '[]'::jsonb)
    from (
      select
        row_number() over (order by sl.date is null, sl.date, p.invitation_priority, p.name)
          as position,
        sl.date,
        sl.status as slot_status,
        b.status as booking_status,
        p.name, p.institution, p.email,
        p.recommending_faculty, p.nomination_rank, p.invitation_priority,
        (
          select i ->> 'status' from jsonb_array_elements(v_view -> 'invitees') i
          where (i ->> 'id')::uuid = p.id
        ) as invitation_status,
        to_char(b.created_at at time zone v_series.timezone, 'YYYY-MM-DD HH24:MI') as reserved_at,
        to_char(b.confirmed_at at time zone v_series.timezone, 'YYYY-MM-DD HH24:MI')
          as confirmed_at
      from (select * from public.slots where series_id = v_series.id) sl
      left join public.bookings b
        on b.slot_id = sl.id and b.status in ('reserved', 'confirmed')
      full join (
        select * from public.invitees where series_id = v_series.id
      ) p on p.id = b.invitee_id
      -- Someone whose details were deleted appears only on the date they still hold.
      where sl.id is not null or p.removed_at is null
    ) r
  ));
end
$$;

-- The log is kept until the series is archived. After that it may be exported and deleted.
create function public.admin_delete_activity(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series public.series := public.admin_series(p_args);
begin
  if v_series.archived_at is null then
    perform public.admin_fail('not_archived');
  end if;
  delete from public.audit_log where series_id = v_series.id;
  perform public.admin_audit(p_admin, v_series.id, 'activity.deleted', 'series', v_series.id);
  return public.admin_activity(p_admin, p_args);
end
$$;

-- The account must already exist. Accounts are made in the Supabase dashboard, never here.
create function public.admin_add_organizer(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_email text;
  v_id uuid;
begin
  select u.id, u.email into v_user_id, v_email from auth.users u
  where lower(u.email) = lower(public.admin_text(p_args, 'email', 254))
    and u.email_confirmed_at is not null
    and u.deleted_at is null;
  if not found then
    perform public.admin_fail('no_such_account');
  end if;
  begin
    insert into public.admins (user_id, email) values (v_user_id, v_email) returning id into v_id;
  exception when unique_violation then
    perform public.admin_fail('already_organizer');
  end;
  perform public.admin_audit(
    p_admin, null, 'organizer.added', 'admin', v_id, jsonb_build_object('email', v_email)
  );
  return public.admin_organizers(p_admin, p_args);
end
$$;

-- Nobody can remove themselves, so there is always at least one organizer.
create function public.admin_remove_organizer(p_admin public.admins, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (p_args ->> 'organizer_id')::uuid;
  v_email text;
begin
  if v_id = p_admin.id then
    perform public.admin_fail('invalid_request');
  end if;
  delete from public.admins where id = v_id returning email into v_email;
  if not found then
    perform public.admin_fail('not_found');
  end if;
  perform public.admin_audit(
    p_admin, null, 'organizer.removed', 'admin', v_id, jsonb_build_object('email', v_email)
  );
  return public.admin_organizers(p_admin, p_args);
end
$$;

-- ---------------------------------------------------------------------------
-- The two ways in
-- ---------------------------------------------------------------------------

create function public.admin_read(p_user_id uuid, p_action text, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin public.admins;
begin
  select * into v_admin from public.admins where user_id = p_user_id;
  if not found then
    return jsonb_build_object('error', 'not_organizer');
  end if;
  return case p_action
    when 'dashboard' then public.admin_dashboard(v_admin, p_args)
    when 'activity' then public.admin_activity(v_admin, p_args)
    when 'organizers' then public.admin_organizers(v_admin, p_args)
    when 'preview_import' then public.admin_import(v_admin, p_args, false)
    else jsonb_build_object('error', 'invalid_request')
  end;
exception
  when sqlstate 'SU001' then
    return jsonb_build_object('error', sqlerrm);
  when data_exception then
    return jsonb_build_object('error', 'invalid_request');
end
$$;

create function public.admin_write(p_user_id uuid, p_action text, p_args jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin public.admins;
begin
  select * into v_admin from public.admins where user_id = p_user_id;
  if not found then
    return jsonb_build_object('error', 'not_organizer');
  end if;

  perform pg_advisory_xact_lock(hashtext('signup.admin_write'));
  -- Another organizer may have removed this one while it waited.
  perform 1 from public.admins where id = v_admin.id;
  if not found then
    return jsonb_build_object('error', 'not_organizer');
  end if;

  if public.hit_rate_limit('admin:' || v_admin.id, 30, interval '1 minute') then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  -- The inner block undoes a refused action but keeps the count above.
  begin
    return case p_action
      when 'save_series' then public.admin_save_series(v_admin, p_args)
      when 'archive_series' then public.admin_archive_series(v_admin, p_args)
      when 'add_slot' then public.admin_add_slot(v_admin, p_args)
      when 'move_slot' then public.admin_move_slot(v_admin, p_args)
      when 'block_slot' then public.admin_block_slot(v_admin, p_args)
      when 'remove_slot' then public.admin_remove_slot(v_admin, p_args)
      when 'save_invitee' then public.admin_save_invitee(v_admin, p_args)
      when 'import' then public.admin_import(v_admin, p_args, true)
      when 'remove_invitee' then public.admin_remove_invitee(v_admin, p_args)
      when 'set_hold' then public.admin_set_hold(v_admin, p_args)
      when 'issue_link' then public.admin_issue_link(v_admin, p_args)
      when 'reveal_link' then public.admin_reveal_link(v_admin, p_args)
      when 'revoke_link' then public.admin_revoke_link(v_admin, p_args)
      when 'set_expiry' then public.admin_set_expiry(v_admin, p_args)
      when 'reserve' then public.admin_reserve(v_admin, p_args)
      when 'confirm' then public.admin_confirm(v_admin, p_args)
      when 'cancel' then public.admin_cancel(v_admin, p_args)
      when 'reassign' then public.admin_reassign(v_admin, p_args)
      when 'resolve_request' then public.admin_resolve_request(v_admin, p_args)
      when 'export' then public.admin_export(v_admin, p_args)
      when 'delete_activity' then public.admin_delete_activity(v_admin, p_args)
      when 'add_organizer' then public.admin_add_organizer(v_admin, p_args)
      when 'remove_organizer' then public.admin_remove_organizer(v_admin, p_args)
      else jsonb_build_object('error', 'invalid_request')
    end;
  exception
    when sqlstate 'SU001' then
      return jsonb_build_object('error', sqlerrm);
    when data_exception then
      return jsonb_build_object('error', 'invalid_request');
  end;
end
$$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated, service_role', f
    );
  end loop;
end
$$;

grant execute on function
  public.admin_read(uuid, text, jsonb),
  public.admin_write(uuid, text, jsonb)
to service_role;
