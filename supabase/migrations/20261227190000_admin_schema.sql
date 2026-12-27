-- What the organizer dashboard adds to the core schema.

alter table public.invitations
  -- The token, encrypted with AES-256-GCM so an organizer can copy the same link again.
  -- The key is an Edge Function secret (INVITATION_TOKEN_KEY). It never reaches this
  -- database, so a copy of the database alone cannot open anyone's link.
  add column token_cipher bytea,
  -- Where to return when a hold ends. Kept up to date while the hold lasts.
  add column status_before_hold text check (
    status_before_hold in ('invited', 'reserved', 'confirmed', 'declined')
  ),
  -- Revoking or replacing a link has to delete the encrypted copy with it.
  add constraint invitations_cipher_only_while_live check (
    token_cipher is null or (token_hash is not null and revoked_at is null)
  );

-- Set when personal details were deleted but the booking history had to stay.
alter table public.invitees add column removed_at timestamptz;

alter table public.admins alter column user_id set not null;

-- 'closed' is a request that no longer applies because the organizer changed the booking.
alter table public.change_requests drop constraint change_requests_status_check;
alter table public.change_requests add constraint change_requests_status_check
  check (status in ('pending', 'approved', 'denied', 'closed'));

alter table public.audit_log
  add column series_id uuid references public.series (id) on delete cascade,
  -- Copied so that the log still says who acted after an organizer is removed.
  add column actor_admin_email text;

update public.audit_log a set series_id = p.series_id
from public.invitees p where p.id = a.actor_invitee_id;

create index audit_log_by_series on public.audit_log (series_id, id desc);

-- The speaker functions name the invitee who acted, which already settles the series.
create function public.set_audit_series()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.series_id is null and new.actor_invitee_id is not null then
    select series_id into new.series_id from public.invitees where id = new.actor_invitee_id;
  end if;
  return new;
end
$$;

create trigger audit_log_series
  before insert on public.audit_log
  for each row execute function public.set_audit_series();

revoke all on function public.set_audit_series()
from public, anon, authenticated, service_role;
