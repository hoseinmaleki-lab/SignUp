import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  call,
  closeDb,
  createSeries,
  db,
  expireInvitation,
  localStack,
  mint,
  resetRateLimits,
  revokeInvitation,
} from '../support.ts';

const TABLES = [
  'series',
  'slots',
  'invitees',
  'invitations',
  'bookings',
  'change_requests',
  'admins',
  'audit_log',
  'rate_limits',
];
const INVALID = { status: 401, body: { error: 'invalid_invitation' } };

beforeEach(resetRateLimits);
afterAll(closeDb);

describe('invitations', () => {
  it('answers unknown, malformed, missing, expired and revoked links identically', async () => {
    const series = await createSeries();
    const [expired, revoked] = [await mint(series.id), await mint(series.id)];
    await expireInvitation(expired.invitationId);
    await revokeInvitation(revoked.invitationId);

    const [slot_id] = Object.values(series.slots);
    for (const token of ['A'.repeat(43), 'short', undefined, 42, expired.token, revoked.token]) {
      expect(await call('invite-session', { token })).toEqual(INVALID);
      expect(await call('book', { token, slot_id })).toEqual(INVALID);
    }
  });

  it('stores only the hash of a token', async () => {
    const series = await createSeries();
    const { token, invitationId } = await mint(series.id);
    const { rows } = await db().query(
      `select row_to_json(i)::text as row, octet_length(token_hash) as size
       from public.invitations i where id = $1`,
      [invitationId],
    );
    expect(rows[0].size).toBe(32);
    expect(rows[0].row).not.toContain(token);
  });
});

describe('what a speaker can see', () => {
  it('never includes anything about another speaker', async () => {
    const series = await createSeries();
    const other = await mint(series.id, {
      name: 'Private Person',
      institution: 'Hidden College',
      email: 'private@example.org',
    });
    const [slot] = Object.values(series.slots);
    await call('book', { token: other.token, slot_id: slot });

    const { token } = await mint(series.id);
    const { body } = await call('invite-session', { token });
    expect(body.dates[0]).toEqual({ id: slot, date: '2027-02-19', status: 'reserved' });
    expect(Object.keys(body).sort()).toEqual([
      'booking',
      'dates',
      'invitation_status',
      'invitee',
      'pending_request',
      'read_only',
      'series',
    ]);
    expect(JSON.stringify(body)).not.toMatch(/private|hidden/i);
    expect(JSON.stringify(body)).not.toContain(other.inviteeId);
  });
});

describe('what a speaker can see about themselves', () => {
  it('is their name and booking, never their email or institution', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id, {
      name: 'Own Name',
      institution: 'Own College',
      email: 'own@example.org',
    });
    const [slot_id] = Object.values(series.slots);
    for (const { body } of [
      await call('invite-session', { token }),
      await call('book', { token, slot_id }),
    ]) {
      expect(body.invitee).toEqual({ name: 'Own Name' });
      expect(JSON.stringify(body)).not.toMatch(/own college|own@example/i);
    }
  });
});

describe('request validation', () => {
  it.each([
    ['not JSON', 'not json'],
    ['an array', []],
  ])('rejects a body that is %s', async (_label, body) => {
    expect(await call('book', body)).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it.each([undefined, 'nope', 7])('rejects a booking for date %j', async (slot_id) => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const result = await call('book', { token, slot_id });
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it.each(['name', 'institution', 'email'])('rejects a booking that sends %s', async (field) => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const [slot_id] = Object.values(series.slots);
    const result = await call('book', { token, slot_id, [field]: 'anything@example.edu' });
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it('rejects an overlong decline comment', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const result = await call('decline', { token, comment: 'x'.repeat(1001) });
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });
});

describe('rate limits', () => {
  it('allows ten booking attempts per invitation, then refuses', async () => {
    const series = await createSeries();
    const [{ token }, other] = [await mint(series.id), await mint(series.id)];
    const [slot_id] = Object.values(series.slots);
    for (let i = 0; i < 10; i++) {
      expect((await call('book', { token, slot_id })).status).toBe(200);
    }
    const limited = { status: 429, body: { error: 'rate_limited' } };
    expect(await call('book', { token, slot_id })).toEqual(limited);
    expect(await call('decline', { token })).toEqual(limited);
    expect((await call('decline', { token: other.token })).status).toBe(200);
  });

  it('allows sixty link opens per address each minute, then refuses', async () => {
    const hit = () =>
      db().query<{ over: boolean }>(
        `select public.hit_rate_limit('test:' || $1, 60, interval '1 hour') as over`,
        ['same-address'],
      );
    const results = [];
    for (let i = 0; i < 61; i++) results.push((await hit()).rows[0].over);
    expect(results.slice(0, 60)).not.toContain(true);
    expect(results[60]).toBe(true);
  });
});

describe('direct database API access', () => {
  let userJwt: string;

  beforeAll(async () => {
    const { apiUrl, publishableKey, secretKey } = localStack();
    const credentials = {
      email: `ordinary-${crypto.randomUUID()}@example.org`,
      password: crypto.randomUUID(),
    };
    const post = (path: string, key: string, body: object) =>
      fetch(`${apiUrl}/auth/v1/${path}`, {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await post('signup', publishableKey, credentials)).ok, 'public sign-up is off').toBe(
      false,
    );
    await post('admin/users', secretKey, { ...credentials, email_confirm: true });
    const session = await post('token?grant_type=password', publishableKey, credentials);
    userJwt = (await session.json()).access_token;
    expect(userJwt).toBeTruthy();
  });

  const roles = [
    ['an anonymous visitor', () => ({ apikey: localStack().publishableKey })],
    [
      'a signed-in user who is not an organizer',
      () => ({ apikey: localStack().publishableKey, Authorization: `Bearer ${userJwt}` }),
    ],
    ['the Edge Functions key', () => ({ apikey: localStack().secretKey })],
  ] as const;

  const headers = (credentials: Record<string, string>) => ({
    ...credentials,
    'Content-Type': 'application/json',
  });

  it.each(roles)('refuses table reads and writes from %s', async (_role, credentials) => {
    const { apiUrl } = localStack();
    for (const table of TABLES) {
      const read = await fetch(`${apiUrl}/rest/v1/${table}?select=*`, {
        headers: headers(credentials()),
      });
      expect([401, 403, 404], `${table} read`).toContain(read.status);
      const write = await fetch(`${apiUrl}/rest/v1/${table}`, {
        method: 'POST',
        headers: headers(credentials()),
        body: '{}',
      });
      expect([401, 403, 404], `${table} write`).toContain(write.status);
    }
  });

  it.each(roles.slice(0, 2))('refuses the booking functions to %s', async (_role, credentials) => {
    const { apiUrl } = localStack();
    const hash = `\\x${'00'.repeat(32)}`;
    const calls = {
      speaker_session: { p_token_hash: hash, p_client_hash: 'x' },
      speaker_decline: { p_token_hash: hash, p_comment: '' },
      speaker_request_change: {
        p_token_hash: hash,
        p_type: 'decline',
        p_message: '',
        p_preferred_slot_id: null,
      },
      speaker_change_booking: { p_token_hash: hash, p_slot_id: crypto.randomUUID() },
      lock_invitation: { p_token_hash: hash },
      hit_rate_limit: { p_bucket: 'x', p_limit: 1, p_window: '1 minute' },
    };
    for (const [name, args] of Object.entries(calls)) {
      const response = await fetch(`${apiUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: headers(credentials()),
        body: JSON.stringify(args),
      });
      expect([401, 403, 404], name).toContain(response.status);
    }
  });

  it('has row level security on every table, with no policies', async () => {
    const { rows } = await db().query(
      `select c.relname from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
       union all
       select policyname from pg_policies where schemaname = 'public'`,
    );
    expect(rows).toEqual([]);
  });
});
