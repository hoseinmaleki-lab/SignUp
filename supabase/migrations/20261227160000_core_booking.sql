-- Core booking schema. See Plans/implementation-plan.md sections 5 to 8.
--
-- Access model: Row Level Security is on for every table with no policies, and all
-- table grants are revoked, including from service_role. The only way in is the
-- SECURITY DEFINER functions in the next migration.

create table public.series (
  id uuid primary key default gen_random_uuid(),
  -- All five are optional. NULL or blank means "leave it off the speaker page".
  title text,
  welcome text,
  location text,
  contact text,
  booking_deadline timestamptz,
  timezone text not null default 'America/New_York',
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.slots (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.series (id) on delete cascade,
  date date not null,
  status text not null default 'open' check (status in ('open', 'blocked')),
  created_at timestamptz not null default now(),
  unique (series_id, date),
  unique (series_id, id)
);

create table public.invitees (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.series (id) on delete cascade,
  -- Nullable so that personal data can be removed while the booking history stays.
  name text,
  institution text,
  email text,
  recommending_faculty text,
  nomination_rank integer,
  invitation_priority integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (series_id, id)
);

create unique index invitees_one_email_per_series
  on public.invitees (series_id, lower(email));

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null,
  invitee_id uuid not null,
  -- SHA-256 of the raw token. The raw token is never stored. The link is reusable: only
  -- expiry, or the organizer revoking or replacing it, stops it from opening.
  token_hash bytea unique check (octet_length(token_hash) = 32),
  status text not null default 'not_invited' check (
    status in ('not_invited', 'invited', 'reserved', 'confirmed', 'declined', 'on_hold')
  ),
  -- Filled in by the invitations_expiry trigger when it is not given.
  expires_at timestamptz not null,
  revoked_at timestamptz,
  declined_comment text,
  created_at timestamptz not null default now(),
  foreign key (series_id, invitee_id)
    references public.invitees (series_id, id) on delete cascade,
  -- Someone on hold keeps the link they had, if any. It opens read-only.
  check (
    revoked_at is not null
    or status = 'on_hold'
    or (token_hash is null) = (status = 'not_invited')
  )
);

create unique index invitations_one_live_per_invitee
  on public.invitations (invitee_id) where revoked_at is null;

-- The end of a series' last date, in the series' own time zone.
create function public.series_last_date_ends(p_series_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (max(sl.date) + 1)::timestamp at time zone s.timezone
  from public.series s
  join public.slots sl on sl.series_id = s.id
  where s.id = p_series_id
  group by s.timezone
$$;

-- Links last six months unless told otherwise, and never end before the last date.
create function public.set_invitation_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.expires_at := greatest(
    coalesce(new.expires_at, now() + interval '6 months'),
    public.series_last_date_ends(new.series_id)
  );
  return new;
end
$$;

create trigger invitations_expiry
  before insert on public.invitations
  for each row execute function public.set_invitation_expiry();

-- Adding a later date extends the links that still work. It does not revive expired ones.
create function public.extend_invitations_to_last_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.invitations
  set expires_at = public.series_last_date_ends(new.series_id)
  where series_id = new.series_id
    and revoked_at is null
    and expires_at > now()
    and expires_at < public.series_last_date_ends(new.series_id);
  return null;
end
$$;

create trigger slots_extend_invitations
  after insert or update of date on public.slots
  for each row execute function public.extend_invitations_to_last_date();

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null,
  slot_id uuid not null,
  invitee_id uuid not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  -- The composite keys make it impossible to book across series.
  foreign key (series_id, slot_id) references public.slots (series_id, id),
  foreign key (series_id, invitee_id) references public.invitees (series_id, id),
  check ((status = 'cancelled') = (cancelled_at is not null))
);

create unique index bookings_one_active_per_slot
  on public.bookings (slot_id) where status in ('reserved', 'confirmed');

create unique index bookings_one_active_per_invitee
  on public.bookings (invitee_id, series_id) where status in ('reserved', 'confirmed');

create table public.change_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  invitee_id uuid not null references public.invitees (id) on delete cascade,
  type text not null check (type in ('change', 'decline')),
  message text,
  preferred_slot_id uuid references public.slots (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create unique index change_requests_one_pending_per_booking
  on public.change_requests (booking_id) where status = 'pending';

create table public.admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'organizer' check (role = 'organizer'),
  created_at timestamptz not null default now()
);

create unique index admins_one_per_email on public.admins (lower(email));

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_admin_id uuid references public.admins (id) on delete set null,
  actor_invitee_id uuid references public.invitees (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  -- Never put raw tokens, token hashes or invitation URLs in here.
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Fixed-window request counters. Keys are hashes, never raw addresses or tokens.
create table public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket, window_start)
);

create index rate_limits_window on public.rate_limits (window_start);

do $$
declare
  t text;
begin
  foreach t in array array[
    'series', 'slots', 'invitees', 'invitations', 'bookings',
    'change_requests', 'admins', 'audit_log', 'rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'revoke all on table public.%I from public, anon, authenticated, service_role', t
    );
  end loop;
end
$$;

revoke all on function
  public.series_last_date_ends(uuid),
  public.set_invitation_expiry(),
  public.extend_invitations_to_last_date()
from public, anon, authenticated, service_role;

-- The first series and its dates are public information. Title, welcome text, location,
-- contact and deadline stay empty until the organizer chooses to fill them in.
with new_series as (
  insert into public.series default values returning id
)
insert into public.slots (series_id, date)
select new_series.id, d.date
from new_series
cross join (
  values
    (date '2027-02-19'),
    (date '2027-02-26'),
    (date '2027-03-05'),
    (date '2027-03-12'),
    (date '2027-03-26'),
    (date '2027-04-02'),
    (date '2027-04-16')
) as d (date);
