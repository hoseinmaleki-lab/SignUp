// Checks a running backend from the outside, without creating a person, an account or a
// booking. The only trace is a few rate-limit rows, which hold hashes and expire in an hour.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Sql } from './hosted.ts';

export interface Backend {
  /** The address of the Supabase project. */
  url: string;
  publishableKey: string;
  /** Reads the backend's database. */
  sql: Sql;
  /** This computer's public address, as the network in front of the backend sees it. */
  ownAddress: () => Promise<string>;
}

export interface CheckResult {
  name: string;
  /** What is wrong, or an empty list. */
  problems: string[];
}

type Check = (backend: Backend) => Promise<string[]>;

const CHECKS: [string, Check][] = [
  ['The speaker functions run, reach the database and refuse an unknown link', speakerFunctions],
  ['The organizer function refuses callers who are not signed in', organizerFunction],
  ['Public sign-up is off, and email with a password is the only way to sign in', signIn],
  ['Browsers cannot reach the tables or database functions directly', directAccess],
  ['The rate limit sees the caller’s real address, which the caller cannot change', callerAddress],
];

export async function checkBackend(backend: Backend): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const [name, check] of CHECKS) results.push({ name, problems: await check(backend) });
  return results;
}

const newToken = () => randomBytes(32).toString('base64url');

/** Calls an Edge Function. Retries server errors, which a function can give while it starts. */
async function callFunction(
  { url, publishableKey }: Backend,
  name: string,
  body: object,
  headers: Record<string, string> = {},
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${url}/functions/v1/${name}`, {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const answer = (await response.json().catch(() => null)) as { error?: string } | null;
    const settled = response.status < 500 && response.status !== 404;
    if (settled || attempt === 5) return `${response.status} ${answer?.error ?? 'no error code'}`;
    await sleep(attempt * 1000);
  }
}

async function speakerFunctions(backend: Backend): Promise<string[]> {
  const slot_id = randomUUID();
  const bodies = {
    'invite-session': {},
    book: { slot_id },
    'change-booking': { slot_id },
    decline: { comment: '' },
    'request-change': { type: 'change', message: 'check' },
  };
  const problems: string[] = [];
  for (const [name, body] of Object.entries(bodies)) {
    const answer = await callFunction(backend, name, { token: newToken(), ...body });
    if (answer !== '401 invalid_invitation') problems.push(`${name} answered ${answer}`);
  }
  return problems;
}

async function organizerFunction(backend: Backend): Promise<string[]> {
  const callers = {
    'without a session': {},
    'with a made-up session': { Authorization: `Bearer ${newToken()}` },
  };
  const problems: string[] = [];
  for (const [who, headers] of Object.entries(callers)) {
    const answer = await callFunction(backend, 'admin', { action: 'dashboard' }, headers);
    if (answer !== '401 not_signed_in') problems.push(`${who}, admin answered ${answer}`);
  }
  return problems;
}

async function signIn({ url, publishableKey }: Backend): Promise<string[]> {
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey } });
  if (!response.ok) return [`the sign-in settings answered ${response.status}`];
  const { disable_signup, external } = (await response.json()) as {
    disable_signup: boolean;
    external: Record<string, boolean>;
  };
  const extra = Object.keys(external).filter((name) => external[name] && name !== 'email');
  return [
    ...(disable_signup ? [] : ['public sign-up is on']),
    ...(external.email ? [] : ['email sign-in is off']),
    ...extra.map((name) => `${name} sign-in is on`),
  ];
}

async function directAccess({ url, publishableKey, sql }: Backend): Promise<string[]> {
  const granted = await sql<{ role: string; name: string }>(`
    select r.role, c.relname::text as name
    from unnest(array['anon', 'authenticated']) as r (role), pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and has_table_privilege(r.role, c.oid, 'select, insert, update, delete')
    union all
    select r.role, p.proname::text || '()'
    from unnest(array['anon', 'authenticated']) as r (role), pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and has_function_privilege(r.role, p.oid, 'execute')`);
  const problems = granted.map(({ role, name }) => `${role} may use ${name}`);

  const tables = await sql<{ name: string; protected: boolean }>(`
    select relname::text as name, relrowsecurity as protected from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by 1`);
  if (tables.length === 0) problems.push('there are no tables');
  for (const table of tables) {
    if (!table.protected) problems.push(`${table.name} has no row level security`);
    const { status } = await fetch(`${url}/rest/v1/${table.name}?select=*&limit=1`, {
      headers: { apikey: publishableKey },
    });
    if (![401, 403, 404].includes(status)) problems.push(`reading ${table.name} gave ${status}`);
  }
  return problems;
}

const ADDRESS_HEADERS = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for', 'true-client-ip'];

/**
 * Opens an unknown link once per header with an invented address in it, then looks at which
 * addresses the rate limit counted. The addresses are from ranges kept for documentation.
 */
async function callerAddress(backend: Backend): Promise<string[]> {
  const own = new Set<string>();
  const invented: Record<string, string> = {};
  for (const [index, header] of ADDRESS_HEADERS.entries()) {
    invented[header] = `203.0.113.${index * 50 + 1 + Math.floor(Math.random() * 50)}`;
    own.add(await backend.ownAddress());
    await callFunction(
      backend,
      'invite-session',
      { token: newToken() },
      {
        [header]: invented[header],
      },
    );
    own.add(await backend.ownAddress());
  }

  const counted = async (address: string) => {
    const hash = createHash('sha256').update(address).digest('hex');
    const rows = await backend.sql(`
      select 1 from public.rate_limits
      where bucket = 'session:${hash}' and window_start > now() - interval '5 minutes'`);
    return rows.length > 0;
  };
  const problems: string[] = [];
  for (const [header, address] of Object.entries(invented)) {
    if (await counted(address)) problems.push(`a caller can choose their address with ${header}`);
  }
  if (await counted('unknown')) problems.push('the functions receive no address header');
  const seen = await Promise.all([...own].map(counted));
  if (!seen.includes(true)) problems.push('the caller’s real address was not counted');
  return problems;
}
