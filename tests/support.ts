import { execFileSync } from 'node:child_process';
import type pg from 'pg';
import {
  connectLocalDatabase,
  mintInvitation,
  type MintOptions,
} from '../scripts/lib/local-database.ts';
import type { Session } from '../supabase/functions/_shared/contract.ts';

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

/** Stands in for the organizer's confirm action, which arrives in Phase 2. */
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

export interface LocalStack {
  apiUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

let stack: LocalStack | undefined;

export function localStack(): LocalStack {
  if (!stack) {
    const output = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const status = JSON.parse(output.slice(output.indexOf('{'))) as Record<string, string>;
    stack = {
      apiUrl: status.API_URL,
      anonKey: status.ANON_KEY,
      serviceRoleKey: status.SERVICE_ROLE_KEY,
    };
  }
  return stack;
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
  const { apiUrl, anonKey } = localStack();
  const response = await fetch(`${apiUrl}/functions/v1/${endpoint}`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
