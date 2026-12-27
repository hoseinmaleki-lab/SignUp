import type pg from 'pg';
import {
  connectLocalDatabase,
  mintInvitation,
  type MintOptions,
} from '../scripts/lib/local-database.ts';
import { createLocalUser, localStack } from '../scripts/lib/local-stack.ts';
import type {
  AdminAction,
  AdminErrorCode,
  Dashboard,
} from '../supabase/functions/_shared/admin-contract.ts';
import type { Session } from '../supabase/functions/_shared/contract.ts';
import type { InviteeFields } from '../supabase/functions/_shared/invitee-fields.ts';

export interface SeriesText {
  title: string | null;
  welcome: string | null;
  location: string | null;
  contact: string | null;
  booking_deadline: Date | null;
}

export const ALL_FILLED: SeriesText = {
  title: 'Finance Research Seminar',
  welcome: 'Thank you for joining us this spring.',
  location: '100 Example Hall',
  contact: 'seminars@example.edu',
  booking_deadline: new Date('2035-01-15T22:00:00Z'),
};

export const ALL_EMPTY: SeriesText = {
  title: null,
  welcome: null,
  location: null,
  contact: null,
  booking_deadline: null,
};

export const DATES = ['2027-02-19', '2027-02-26', '2027-03-05'];

export interface TestSeries {
  id: string;
  /** Slot ids by date. */
  slots: Record<string, string>;
}

export { localStack };

let pool: pg.Pool | undefined;

export function db(): pg.Pool {
  return (pool ??= connectLocalDatabase());
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/** Every test gets its own series, so tests never see each other's bookings. */
export async function createSeries(
  text: Partial<SeriesText> = {},
  dates: string[] = DATES,
): Promise<TestSeries> {
  const s = { ...ALL_EMPTY, ...text };
  const series = await db().query<{ id: string }>(
    `insert into public.series (title, welcome, location, contact, booking_deadline)
     values ($1, $2, $3, $4, $5) returning id`,
    [s.title, s.welcome, s.location, s.contact, s.booking_deadline],
  );
  const id = series.rows[0].id;
  const slots = await db().query<{ id: string; date: string }>(
    `insert into public.slots (series_id, date) select $1, unnest($2::date[])
     returning id, date::text`,
    [id, dates],
  );
  return { id, slots: Object.fromEntries(slots.rows.map((row) => [row.date, row.id])) };
}

export function mint(seriesId: string, options: Omit<MintOptions, 'seriesId'> = {}) {
  return mintInvitation(db(), { seriesId, ...options });
}

/** Confirms directly, for tests that are not about the organizer. */
export async function confirmBooking(inviteeId: string): Promise<string> {
  const { rows } = await db().query<{ id: string }>(
    `update public.bookings set status = 'confirmed', confirmed_at = now()
     where invitee_id = $1 and status = 'reserved' returning id`,
    [inviteeId],
  );
  await db().query(`update public.invitations set status = 'confirmed' where invitee_id = $1`, [
    inviteeId,
  ]);
  return rows[0].id;
}

export async function expireInvitation(invitationId: string): Promise<void> {
  await db().query(
    `update public.invitations set expires_at = now() - interval '1 second' where id = $1`,
    [invitationId],
  );
}

export async function revokeInvitation(invitationId: string): Promise<void> {
  await db().query('update public.invitations set revoked_at = now() where id = $1', [
    invitationId,
  ]);
}

export async function passDeadline(seriesId: string): Promise<void> {
  await db().query(
    `update public.series set booking_deadline = now() - interval '1 minute' where id = $1`,
    [seriesId],
  );
}

export async function putOnHold(inviteeId: string): Promise<void> {
  await db().query(`update public.invitations set status = 'on_hold' where invitee_id = $1`, [
    inviteeId,
  ]);
}

export async function archiveSeries(seriesId: string): Promise<void> {
  await db().query('update public.series set archived_at = now() where id = $1', [seriesId]);
}

export async function resetRateLimits(): Promise<void> {
  await db().query('delete from public.rate_limits');
}

export interface ApiResult {
  status: number;
  body: Session & { error?: string };
}

/** Calls a speaker endpoint the way the website does. */
export async function call(
  endpoint: 'invite-session' | 'book' | 'change-booking' | 'decline' | 'request-change',
  body: unknown,
): Promise<ApiResult> {
  const { apiUrl, publishableKey } = localStack();
  const response = await fetch(`${apiUrl}/functions/v1/${endpoint}`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export interface TestAccount {
  email: string;
  password: string;
  jwt: string;
}

/** A confirmed account that can sign in but is not an organizer. */
export async function createAccount(): Promise<TestAccount> {
  const email = `account-${crypto.randomUUID()}@example.org`;
  const password = crypto.randomUUID();
  await createLocalUser(email, password);
  const { apiUrl, publishableKey } = localStack();
  const response = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { email, password, jwt: (await response.json()).access_token };
}

export async function createOrganizer(): Promise<TestAccount> {
  const account = await createAccount();
  await db().query(
    `insert into public.admins (user_id, email) select id, email from auth.users where email = $1`,
    [account.email],
  );
  return account;
}

export interface AdminResult<T> {
  status: number;
  body: T & { error?: AdminErrorCode };
}

/** Calls the organizer endpoint the way the dashboard does. */
export async function admin<T = Dashboard>(
  jwt: string | null,
  action: AdminAction | string,
  args: object = {},
): Promise<AdminResult<T>> {
  const { apiUrl, publishableKey } = localStack();
  const response = await fetch(`${apiUrl}/functions/v1/admin`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      'Content-Type': 'application/json',
      ...(jwt === null ? {} : { Authorization: `Bearer ${jwt}` }),
    },
    body: JSON.stringify({ action, ...args }),
  });
  return { status: response.status, body: await response.json() };
}

let people = 0;

/** Adds an invented person through the organizer API, and returns their id. */
export async function addInvitee(
  jwt: string,
  seriesId: string,
  fields: InviteeFields = {},
): Promise<string> {
  const email = fields.email ?? `person-${++people}-${crypto.randomUUID()}@example.edu`;
  const { status, body } = await admin(jwt, 'save_invitee', {
    series_id: seriesId,
    fields: { name: `Person ${people}`, institution: 'Example University', ...fields, email },
  });
  if (status !== 200) throw new Error(`save_invitee: ${body.error}`);
  return body.invitees.find((invitee) => invitee.email === email)!.id;
}

/** Creates a link through the organizer API and reads it back the way "copy" does. */
export async function issueLink(jwt: string, inviteeId: string, replace = false): Promise<string> {
  const issued = await admin(jwt, 'issue_link', { invitee_id: inviteeId, replace });
  if (issued.status !== 200) throw new Error(`issue_link: ${issued.body.error}`);
  const { body } = await admin<{ token: string }>(jwt, 'reveal_link', { invitee_id: inviteeId });
  return body.token;
}
