import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type ActivityEntry,
  ADMIN_ACTIONS,
  type Dashboard,
  type ExportRow,
  type ImportPreview,
  type Organizer,
} from '../../supabase/functions/_shared/admin-contract.ts';
import {
  addInvitee,
  admin,
  ALL_FILLED,
  call,
  closeDb,
  createAccount,
  createOrganizer,
  createSeries,
  db,
  issueLink,
  localStack,
  mint,
  resetRateLimits,
  type TestAccount,
} from '../support.ts';

const [FEB_19, FEB_26, MAR_5] = ['2027-02-19', '2027-02-26', '2027-03-05'];
const INVALID_LINK = { status: 401, body: { error: 'invalid_invitation' } };
const refused = (status: number, error: string) => ({ status, body: { error } });

let organizer: TestAccount;
let outsider: TestAccount;

const act = <T = Dashboard>(action: string, args: object = {}) =>
  admin<T>(organizer.jwt, action, args);
const open = (token: string) => call('invite-session', { token });
const book = (token: string, slot_id: string) => call('book', { token, slot_id });
const person = (body: Dashboard, id: string) => body.invitees.find((p) => p.id === id)!;
const slot = (body: Dashboard, date: string) => body.slots.find((s) => s.date === date)!;

/** A series with one person who has a link. */
async function invited(fields = {}) {
  const series = await createSeries();
  const id = await addInvitee(organizer.jwt, series.id, fields);
  return { series, id, token: await issueLink(organizer.jwt, id) };
}

async function dashboard(seriesId: string): Promise<Dashboard> {
  return (await act('dashboard', { series_id: seriesId })).body;
}

/** Books a date as the speaker and returns the booking's id. */
async function booked(seriesId: string, token: string, slotId: string): Promise<string> {
  expect((await book(token, slotId)).status).toBe(200);
  const { slots } = await dashboard(seriesId);
  return slots.find((s) => s.id === slotId)!.booking!.id;
}

beforeAll(async () => {
  [organizer, outsider] = [await createOrganizer(), await createAccount()];
});
beforeEach(resetRateLimits);
afterAll(closeDb);

describe('who may use the organizer API', () => {
  /** One plausible request for every action there is, against real records. */
  async function everyRequest() {
    const { series, id, token } = await invited({ name: 'Private Person' });
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    const target = { invitee_id: id };
    const requests: Record<keyof typeof ADMIN_ACTIONS, object> = {
      dashboard: { series_id: series.id },
      activity: { series_id: series.id },
      organizers: {},
      preview_import: {
        series_id: series.id,
        rows: [{ line: 2, fields: { name: 'A', institution: 'B', email: 'a@example.edu' } }],
      },
      save_series: { series_id: series.id, title: 'Taken over' },
      archive_series: { series_id: series.id, archived: true },
      add_slot: { series_id: series.id, date: '2027-05-07' },
      move_slot: { slot_id: series.slots[FEB_19], date: '2027-05-07' },
      block_slot: { slot_id: series.slots[FEB_19], blocked: true },
      remove_slot: { slot_id: series.slots[FEB_26] },
      save_invitee: {
        series_id: series.id,
        fields: { name: 'A', institution: 'B', email: 'a@example.edu' },
      },
      import: {
        series_id: series.id,
        rows: [{ line: 2, fields: { name: 'A', institution: 'B', email: 'a@example.edu' } }],
      },
      remove_invitee: target,
      set_hold: { ...target, on_hold: true },
      issue_link: { ...target, replace: true },
      reveal_link: target,
      revoke_link: target,
      set_expiry: { ...target, expires_on: '2030-01-01' },
      reserve: { ...target, slot_id: series.slots[FEB_26] },
      confirm: { booking_id },
      cancel: { booking_id },
      reassign: { ...target, booking_id, previous_becomes: 'invited' },
      resolve_request: { request_id: crypto.randomUUID(), approve: true },
      export: { series_id: series.id },
      delete_activity: { series_id: series.id },
      add_organizer: { email: outsider.email },
      remove_organizer: { organizer_id: crypto.randomUUID() },
    };
    return { series, requests };
  }

  it('gives nothing to signed-in people who are not organizers, and nothing changes', async () => {
    const { series, requests } = await everyRequest();
    const before = await dashboard(series.id);
    expect(Object.keys(requests).sort()).toEqual(Object.keys(ADMIN_ACTIONS).sort());
    for (const [action, args] of Object.entries(requests)) {
      expect(await admin(outsider.jwt, action, args), action).toEqual(
        refused(403, 'not_organizer'),
      );
    }
    expect(await dashboard(series.id)).toEqual(before);
  });

  it('refuses every action without a valid session', async () => {
    const { requests } = await everyRequest();
    const forged = `${organizer.jwt.slice(0, -6)}AAAAAA`;
    const { publishableKey, secretKey } = localStack();
    for (const [action, args] of Object.entries(requests)) {
      expect(await admin(null, action, args), action).toEqual(refused(401, 'not_signed_in'));
    }
    for (const jwt of [forged, publishableKey, secretKey, 'nonsense']) {
      expect(await admin(jwt, 'dashboard')).toEqual(refused(401, 'not_signed_in'));
    }
  });

  it('stops working as soon as someone signs out or is no longer an organizer', async () => {
    const [leaving, removed] = [await createOrganizer(), await createOrganizer()];
    expect((await admin(leaving.jwt, 'dashboard')).status).toBe(200);
    const { apiUrl, publishableKey } = localStack();
    await fetch(`${apiUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: publishableKey, Authorization: `Bearer ${leaving.jwt}` },
    });
    expect(await admin(leaving.jwt, 'dashboard')).toEqual(refused(401, 'not_signed_in'));

    const list = await act<{ organizers: Organizer[] }>('organizers');
    const { id } = list.body.organizers.find(({ email }) => email === removed.email)!;
    expect((await act('remove_organizer', { organizer_id: id })).status).toBe(200);
    expect(await admin(removed.jwt, 'dashboard')).toEqual(refused(403, 'not_organizer'));
  });

  it('keeps the database functions out of reach of browsers', async () => {
    const { apiUrl, publishableKey } = localStack();
    const { rows } = await db().query<{ proname: string }>(
      `select proname from pg_proc
       where pronamespace = 'public'::regnamespace and proname like 'admin%'`,
    );
    expect(rows.length).toBeGreaterThan(30);
    const body = JSON.stringify({ p_user_id: crypto.randomUUID(), p_action: 'x', p_args: {} });
    for (const jwt of [null, outsider.jwt, organizer.jwt]) {
      for (const { proname } of rows) {
        const response = await fetch(`${apiUrl}/rest/v1/rpc/${proname}`, {
          method: 'POST',
          headers: {
            apikey: publishableKey,
            ...(jwt === null ? {} : { Authorization: `Bearer ${jwt}` }),
            'Content-Type': 'application/json',
          },
          body,
        });
        expect([401, 403, 404], proname).toContain(response.status);
      }
    }
    const granted = await db().query<{ name: string }>(
      `select p.proname as name from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and has_function_privilege('service_role', p.oid, 'execute')
       order by 1`,
    );
    expect(granted.rows.map(({ name }) => name)).toEqual([
      'admin_read',
      'admin_write',
      'speaker_book',
      'speaker_change_booking',
      'speaker_decline',
      'speaker_request_change',
      'speaker_session',
    ]);
  });

  it('rejects unknown actions, unknown fields and malformed values', async () => {
    const series = await createSeries();
    const invalid = refused(400, 'invalid_request');
    expect(await act('drop_everything')).toEqual(invalid);
    expect(await act('constructor')).toEqual(invalid);
    expect(await act('dashboard', { series_id: series.id, extra: 1 })).toEqual(invalid);
    expect(await act('dashboard', { series_id: 'nope' })).toEqual(invalid);
    expect(await act('add_slot', { series_id: series.id, date: '2027-02-30' })).toEqual(invalid);
    expect(await act('add_slot', { series_id: series.id, date: '20270-02-03' })).toEqual(invalid);
    expect(await act('add_slot', { series_id: series.id })).toEqual(invalid);
    expect(await act('save_series', { series_id: series.id, title: 7 })).toEqual(invalid);
    expect(await act('save_series', { series_id: series.id, timezone: 'Mars/Base' })).toEqual(
      invalid,
    );
    expect(await act('dashboard', { series_id: crypto.randomUUID() })).toEqual(
      refused(404, 'not_found'),
    );
  });

  it('allows thirty changes a minute for each organizer, then refuses', async () => {
    const series = await createSeries();
    const change = () =>
      act('block_slot', { slot_id: series.slots[FEB_19], blocked: true }).then((r) => r.status);
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push(await change());
    // The run can straddle two windows, in which case none is refused.
    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(200));
    expect([200, 429]).toContain(statuses[30]);
    const { rows } = await db().query<{ hits: number }>(
      `select sum(hits)::int as hits from public.rate_limits where bucket like 'admin:%'`,
    );
    expect(rows[0].hits).toBe(31);
    expect((await act('dashboard', { series_id: series.id })).status).toBe(200);
  });
});

describe('a personal link', () => {
  it('can be copied again at any time and is the same link every time', async () => {
    const { series, id, token } = await invited();
    const reveal = async () =>
      (await act<{ token: string }>('reveal_link', { invitee_id: id })).body.token;

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await reveal()).toBe(token);
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    expect(await reveal()).toBe(token);
    await act('confirm', { booking_id });
    expect(await reveal()).toBe(token);
    await act('set_hold', { invitee_id: id, on_hold: true });
    expect(await reveal()).toBe(token);
    await act('archive_series', { series_id: series.id, archived: true });
    expect(await reveal()).toBe(token);
    expect((await open(token)).status).toBe(200);
  });

  it('is stored only as a hash and an encrypted copy, and the key is not in the database', async () => {
    const { id, token } = await invited();
    const { rows } = await db().query(
      `select token_hash = sha256(convert_to($2, 'utf8')) as hash_matches,
              octet_length(token_cipher) as cipher_bytes,
              position(convert_to($2, 'utf8') in token_cipher) as raw_at
       from public.invitations where invitee_id = $1`,
      [id, token],
    );
    // 12 bytes of nonce, 43 of token, 16 of authentication tag.
    expect(rows).toEqual([{ hash_matches: true, cipher_bytes: 71, raw_at: 0 }]);

    for (const table of ['invitations', 'invitees', 'audit_log', 'rate_limits', 'series']) {
      const found = await db().query(
        `select 1 from public.${table} t where position($1 in t::text) > 0`,
        [token],
      );
      expect(found.rowCount, table).toBe(0);
    }
  });

  it('seals the same way twice only by chance, so equal copies reveal nothing', async () => {
    const [a, b] = [await invited(), await invited()];
    const { rows } = await db().query<{ iv: string }>(
      `select encode(substring(token_cipher for 12), 'hex') as iv
       from public.invitations where invitee_id = any($1)`,
      [[a.id, b.id]],
    );
    expect(rows[0].iv).not.toBe(rows[1].iv);
  });

  it('is never part of the dashboard, the export or the activity log', async () => {
    const { series, id, token } = await invited();
    const { rows } = await db().query<{ hash: string; cipher: string }>(
      `select encode(token_hash, 'hex') as hash, encode(token_cipher, 'hex') as cipher
       from public.invitations where invitee_id = $1`,
      [id],
    );
    for (const action of ['dashboard', 'export', 'activity']) {
      const text = JSON.stringify((await act(action, { series_id: series.id })).body);
      for (const secret of [token, rows[0].hash, rows[0].cipher]) {
        expect(text, action).not.toContain(secret);
      }
    }
  });

  it('is logged each time it is shown, without the link', async () => {
    const { series, id, token } = await invited();
    await act('reveal_link', { invitee_id: id });
    const { rows } = await db().query(
      `select actor_admin_email, entity_type, entity_id, metadata
       from public.audit_log where series_id = $1 and action = 'link.revealed'`,
      [series.id],
    );
    const entry = {
      actor_admin_email: organizer.email,
      entity_type: 'invitee',
      entity_id: id,
      metadata: {},
    };
    expect(rows).toEqual([entry, entry]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('stops working when replaced, and the booking stays', async () => {
    const { series, id, token } = await invited();
    await booked(series.id, token, series.slots[FEB_19]);
    const next = await issueLink(organizer.jwt, id, true);

    expect(next).not.toBe(token);
    expect(await open(token)).toEqual(INVALID_LINK);
    expect((await open(next)).body.booking).toMatchObject({ date: FEB_19, status: 'reserved' });
    expect(person(await dashboard(series.id), id).status).toBe('reserved');

    const { rows } = await db().query(
      `select revoked_at is not null as revoked, token_cipher is null as wiped
       from public.invitations where invitee_id = $1 order by created_at`,
      [id],
    );
    expect(rows).toEqual([
      { revoked: true, wiped: true },
      { revoked: false, wiped: false },
    ]);
  });

  it('loses its encrypted copy when it is revoked', async () => {
    const { series, id, token } = await invited();
    const { body } = await act('revoke_link', { invitee_id: id });
    expect(person(body, id)).toMatchObject({ status: 'not_invited', link: null });
    expect(await open(token)).toEqual(INVALID_LINK);
    expect(await act('reveal_link', { invitee_id: id })).toEqual(refused(409, 'no_link'));
    const { rows } = await db().query(
      'select token_cipher from public.invitations where series_id = $1',
      [series.id],
    );
    expect(rows).toEqual([{ token_cipher: null }]);
    await expect(
      db().query(`update public.invitations set token_cipher = '\\x00' where series_id = $1`, [
        series.id,
      ]),
    ).rejects.toThrow('invitations_cipher_only_while_live');
  });

  it('cannot be created twice or replaced when there is none', async () => {
    const { series, id } = await invited();
    expect(await act('issue_link', { invitee_id: id })).toEqual(refused(409, 'link_exists'));
    const other = await addInvitee(organizer.jwt, series.id);
    expect(await act('issue_link', { invitee_id: other, replace: true })).toEqual(
      refused(409, 'no_link'),
    );
  });

  it('says so when a link has no readable copy, and the link still works', async () => {
    const series = await createSeries();
    const old = await mint(series.id);
    const missing = refused(409, 'link_not_stored');
    expect(person(await dashboard(series.id), old.inviteeId).link).toMatchObject({
      can_copy: false,
    });
    expect(await act('reveal_link', { invitee_id: old.inviteeId })).toEqual(missing);

    // A copy moved from another row was sealed for another hash.
    const { id } = await invited();
    await db().query(
      `update public.invitations set token_cipher = (
         select token_cipher from public.invitations where invitee_id = $1
       ) where invitee_id = $2`,
      [id, old.inviteeId],
    );
    expect(await act('reveal_link', { invitee_id: old.inviteeId })).toEqual(missing);
    expect((await open(old.token)).status).toBe(200);
  });

  it('expires at the later of six months and the last date, and can be moved later', async () => {
    const { series, id, token } = await invited();
    const { rows } = await db().query<{ later: boolean }>(
      `select expires_at >= now() + interval '6 months' - interval '1 minute' as later
       from public.invitations where invitee_id = $1`,
      [id],
    );
    expect(rows[0].later).toBe(true);

    const early = refused(400, 'expiry_too_early');
    expect(await act('set_expiry', { invitee_id: id, expires_on: '2027-03-04' })).toEqual(early);
    expect(await act('set_expiry', { invitee_id: id, expires_on: '2020-01-01' })).toEqual(early);

    const { body } = await act('set_expiry', { invitee_id: id, expires_on: MAR_5 });
    expect(person(body, id).link).toMatchObject({
      expires_on: MAR_5,
      expires_at: '2027-03-06T05:00:00+00:00',
      expired: false,
    });
    const extended = await act('add_slot', { series_id: series.id, date: '2028-01-14' });
    expect(person(extended.body, id).link!.expires_on).toBe('2028-01-14');
    expect((await open(token)).status).toBe(200);
  });

  it('can be revived by a later expiry', async () => {
    const { id, token } = await invited();
    await db().query(
      `update public.invitations set expires_at = now() - interval '1 day' where invitee_id = $1`,
      [id],
    );
    expect(await open(token)).toEqual(INVALID_LINK);
    const { body } = await act('set_expiry', { invitee_id: id, expires_on: '2030-01-01' });
    expect(person(body, id).link!.expired).toBe(false);
    expect((await open(token)).status).toBe(200);
  });
});

describe('invitees', () => {
  it('can be added and corrected, and the greeting follows', async () => {
    const { series, id, token } = await invited({
      name: 'Avery Exmaple',
      email: 'avery@example.edu',
    });
    const fields = {
      name: 'Avery Example',
      institution: 'Example University',
      email: 'avery@example.edu',
      nomination_rank: '2',
      recommending_faculty: ' ',
    };
    const { body } = await act('save_invitee', { invitee_id: id, fields });
    expect(person(body, id)).toMatchObject({
      name: 'Avery Example',
      institution: 'Example University',
      nomination_rank: 2,
      recommending_faculty: null,
      status: 'invited',
    });
    expect((await open(token)).body.invitee).toEqual({ name: 'Avery Example' });
    const { rows } = await db().query(
      `select metadata from public.audit_log where series_id = $1 and action = 'invitee.updated'`,
      [series.id],
    );
    expect(rows).toEqual([{ metadata: { fields: ['name', 'nomination_rank'] } }]);
  });

  it.each([
    ['no name', { name: ' ' }],
    ['a bad email', { email: 'not an email' }],
    ['a rank that is not a number', { nomination_rank: 'first' }],
    ['a column that does not exist', { shoe_size: '9' }],
  ])('are refused with %s', async (_label, fields) => {
    const series = await createSeries();
    const good = { name: 'A', institution: 'B', email: 'a@example.edu' };
    expect(
      await act('save_invitee', { series_id: series.id, fields: { ...good, ...fields } }),
    ).toEqual(refused(400, 'invalid_request'));
    expect((await dashboard(series.id)).invitees).toEqual([]);
  });

  it('have one email each per series, whatever the capitals', async () => {
    const series = await createSeries();
    await addInvitee(organizer.jwt, series.id, { email: 'same@example.edu' });
    const fields = { name: 'B', institution: 'C', email: 'SAME@example.edu' };
    expect(await act('save_invitee', { series_id: series.id, fields })).toEqual(
      refused(409, 'duplicate_email'),
    );
    const other = await createSeries();
    expect((await act('save_invitee', { series_id: other.id, fields })).status).toBe(200);
  });

  it('on hold can open their link but not act, then go back to where they were', async () => {
    const { series, id, token } = await invited();
    const hold = (on_hold: boolean) => act('set_hold', { invitee_id: id, on_hold });

    expect(person((await hold(true)).body, id).status).toBe('on_hold');
    expect((await open(token)).body).toMatchObject({
      read_only: true,
      invitation_status: 'invited',
    });
    expect(await book(token, series.slots[FEB_19])).toEqual(refused(403, 'booking_closed'));
    expect(person((await hold(false)).body, id).status).toBe('invited');

    await call('decline', { token, comment: 'A teaching clash' });
    await hold(true);
    expect(person((await hold(false)).body, id)).toMatchObject({
      status: 'declined',
      declined_comment: 'A teaching clash',
    });

    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await hold(true);
    await act('confirm', { booking_id });
    expect(person((await hold(false)).body, id).status).toBe('confirmed');
    await hold(true);
    await act('cancel', { booking_id });
    expect(person((await hold(false)).body, id).status).toBe('invited');
  });

  it('can be on hold without a link, and stay on hold when they get or lose one', async () => {
    const series = await createSeries();
    const id = await addInvitee(organizer.jwt, series.id);
    const status = async () => person(await dashboard(series.id), id).status;
    await act('set_hold', { invitee_id: id, on_hold: true });
    expect(await status()).toBe('on_hold');
    const token = await issueLink(organizer.jwt, id);
    expect(await status()).toBe('on_hold');
    expect((await open(token)).body.read_only).toBe(true);
    await issueLink(organizer.jwt, id, true);
    expect(await status()).toBe('on_hold');
    await act('revoke_link', { invitee_id: id });
    expect(await status()).toBe('on_hold');
    await act('set_hold', { invitee_id: id, on_hold: false });
    expect(await status()).toBe('not_invited');
  });

  it('are deleted entirely when they never booked', async () => {
    const { series, id, token } = await invited({ name: 'Gone Person' });
    const { body } = await act('remove_invitee', { invitee_id: id });
    expect(body.invitees).toEqual([]);
    expect(await open(token)).toEqual(INVALID_LINK);
    const { rows } = await db().query(
      `select (select count(*)::int from public.invitees where series_id = $1) as people,
              (select count(*)::int from public.invitations where series_id = $1) as links`,
      [series.id],
    );
    expect(rows).toEqual([{ people: 0, links: 0 }]);
  });

  it('leave only an anonymous booking when they had one', async () => {
    const { series, id, token } = await invited({
      name: 'Quillon Vexford',
      institution: 'Vexford College',
      email: 'quillon@example.edu',
      recommending_faculty: 'Vexford Sponsor',
    });
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('confirm', { booking_id });
    await call('request-change', { token, type: 'change', message: 'Vexford family matter' });

    const { body } = await act('remove_invitee', { invitee_id: id });
    expect(body.invitees).toEqual([]);
    expect(body.requests).toEqual([]);
    expect(slot(body, FEB_19).booking).toMatchObject({ status: 'confirmed', name: null });
    expect(await open(token)).toEqual(INVALID_LINK);
    expect(await act('reveal_link', { invitee_id: id })).toEqual(refused(404, 'not_found'));

    const dump = await db().query<{ text: string }>(
      `select concat(
         (select string_agg(t::text, ' ') from public.invitees t where series_id = $1),
         (select string_agg(t::text, ' ') from public.invitations t where series_id = $1),
         (select string_agg(t::text, ' ') from public.change_requests t where invitee_id = $2),
         (select string_agg(t::text, ' ') from public.audit_log t where series_id = $1)
       ) as text`,
      [series.id, id],
    );
    expect(dump.rows[0].text).not.toMatch(/vexford|quillon/i);
    const live = await db().query(
      `select 1 from public.invitations
       where series_id = $1 and (revoked_at is null or token_cipher is not null)`,
      [series.id],
    );
    expect(live.rowCount).toBe(0);
  });
});

describe('import', () => {
  const row = (line: number, email: string, more = {}) => ({
    line,
    fields: { name: `Person ${line}`, institution: 'Example University', email, ...more },
  });

  it('previews without writing, then writes everything', async () => {
    const series = await createSeries();
    const kept = await addInvitee(organizer.jwt, series.id, {
      name: 'Old Name',
      email: 'known@example.edu',
      recommending_faculty: 'Prof. Sample',
    });
    const token = await issueLink(organizer.jwt, kept);
    const rows = [
      row(2, 'KNOWN@example.edu', { nomination_rank: '4' }),
      row(3, 'fresh@example.edu', { invitation_priority: '1', recommending_faculty: '' }),
    ];
    const args = { series_id: series.id, rows };

    const preview = await act<ImportPreview>('preview_import', args);
    expect(preview.body.rows).toMatchObject([
      { line: 2, result: 'update', changes: ['name', 'nomination_rank'], problems: [] },
      { line: 3, result: 'new', changes: [], problems: [] },
    ]);
    expect((await dashboard(series.id)).invitees).toHaveLength(1);

    const { body } = await act('import', args);
    expect(body.invitees.map((p) => [p.name, p.email, p.status])).toEqual([
      ['Person 3', 'fresh@example.edu', 'not_invited'],
      ['Person 2', 'known@example.edu', 'invited'],
    ]);
    // The file had no such column, so the value stays.
    expect(person(body, kept)).toMatchObject({
      nomination_rank: 4,
      recommending_faculty: 'Prof. Sample',
    });
    expect((await open(token)).body.invitee.name).toBe('Person 2');

    const again = await act<ImportPreview>('preview_import', args);
    expect(again.body.rows.map(({ result, changes }) => [result, changes])).toEqual([
      ['update', []],
      ['update', []],
    ]);
  });

  it('points at each bad row and then writes none of them', async () => {
    const series = await createSeries();
    const rows = [
      row(2, 'good@example.edu'),
      row(3, 'twice@example.edu'),
      row(4, 'not an email'),
      row(5, ' Twice@example.edu'),
      row(6, 'blank@example.edu', { name: ' ', institution: '' }),
      row(7, 'rank@example.edu', { nomination_rank: '1.5', invitation_priority: 'high' }),
      row(8, 'long@example.edu', { name: 'x'.repeat(201) }),
    ];
    const args = { series_id: series.id, rows };
    const { status, body } = await act<ImportPreview>('preview_import', args);
    expect(status).toBe(200);
    expect(body.rows.map(({ line, result, problems }) => [line, result, problems])).toEqual([
      [2, 'new', []],
      [3, 'error', ['Same email as row 5']],
      [4, 'error', ['Email is not a valid address']],
      [5, 'error', ['Same email as row 3']],
      [6, 'error', ['Name is missing', 'Institution is missing']],
      [
        7,
        'error',
        ['Nomination rank is not a whole number', 'Invitation priority is not a whole number'],
      ],
      [8, 'error', ['Name is too long']],
    ]);
    expect(await act('import', args)).toEqual(refused(400, 'import_has_errors'));
    expect((await dashboard(series.id)).invitees).toEqual([]);
  });

  it('is all or nothing even if the database is asked directly', async () => {
    const series = await createSeries();
    const { rows } = await db().query<{ result: { error?: string } }>(
      `select public.admin_write(
         (select user_id from public.admins where email = $1), 'import', $2
       ) as result`,
      [
        organizer.email,
        JSON.stringify({
          series_id: series.id,
          rows: [
            { name: 'A', institution: 'B', email: 'fine@example.edu' },
            { name: null, institution: 'B', email: 'bad@example.edu' },
          ],
        }),
      ],
    );
    expect(rows[0].result).toEqual({ error: 'invalid_request' });
    expect((await dashboard(series.id)).invitees).toEqual([]);
  });

  it.each([
    ['no rows', []],
    ['too many rows', Array.from({ length: 501 }, (_, i) => row(i + 2, `p${i}@example.edu`))],
    ['an unknown column', [row(2, 'a@example.edu', { token: 'x' })]],
    ['numbers instead of text', [row(2, 'a@example.edu', { nomination_rank: 1 })]],
    ['repeated line numbers', [row(2, 'a@example.edu'), row(2, 'b@example.edu')]],
  ])('refuses %s', async (_label, rows) => {
    const series = await createSeries();
    for (const action of ['preview_import', 'import']) {
      expect(await act(action, { series_id: series.id, rows })).toEqual(
        refused(400, 'invalid_request'),
      );
    }
  });
});

describe('dates', () => {
  it('can be added, moved, blocked, reopened and removed', async () => {
    const { series, token } = await invited();
    const added = await act('add_slot', { series_id: series.id, date: '2027-04-09' });
    const slot_id = slot(added.body, '2027-04-09').id;
    expect(await act('add_slot', { series_id: series.id, date: '2027-04-09' })).toEqual(
      refused(409, 'date_exists'),
    );
    expect(await act('move_slot', { slot_id, date: FEB_19 })).toEqual(refused(409, 'date_exists'));

    const moved = await act('move_slot', { slot_id, date: '2027-04-23' });
    expect(moved.body.slots.map((s) => s.date)).toEqual([FEB_19, FEB_26, MAR_5, '2027-04-23']);

    await act('block_slot', { slot_id, blocked: true });
    expect(await book(token, slot_id)).toEqual(refused(403, 'booking_closed'));
    await act('block_slot', { slot_id, blocked: false });
    await booked(series.id, token, slot_id);

    expect(await act('remove_slot', { slot_id })).toEqual(refused(409, 'slot_has_booking'));
    await call('decline', { token });
    const removed = await act('remove_slot', { slot_id });
    expect(removed.body.slots).toHaveLength(3);
    expect((await open(token)).body.dates).toHaveLength(3);
  });

  it('do not lose a booking made while they are being removed', async () => {
    for (let round = 0; round < 5; round++) {
      await resetRateLimits();
      const { series, token } = await invited();
      const slot_id = series.slots[MAR_5];
      const [removal, booking] = await Promise.all([
        act('remove_slot', { slot_id }),
        book(token, slot_id),
      ]);
      const outcome = [removal.status, booking.status];
      expect([
        [200, 400],
        [409, 200],
      ]).toContainEqual(outcome);
    }
  });
});

describe('bookings', () => {
  it('can be made for someone without a link, and count as their one booking', async () => {
    const series = await createSeries();
    const id = await addInvitee(organizer.jwt, series.id);
    const reserve = (date: string) =>
      act('reserve', { invitee_id: id, slot_id: series.slots[date] });
    const { body } = await reserve(FEB_19);
    expect(slot(body, FEB_19).booking).toMatchObject({ status: 'reserved', invitee_id: id });
    expect(person(body, id)).toMatchObject({ status: 'reserved', link: null, date: FEB_19 });
    expect(await reserve(FEB_26)).toEqual(refused(409, 'already_booked'));

    const token = await issueLink(organizer.jwt, id);
    expect((await open(token)).body.booking).toMatchObject({ date: FEB_19 });
    expect((await open(token)).body.invitation_status).toBe('reserved');

    const other = await addInvitee(organizer.jwt, series.id);
    const taken = { invitee_id: other, slot_id: series.slots[FEB_19] };
    expect(await act('reserve', taken)).toEqual(refused(409, 'slot_taken'));
    await act('block_slot', { slot_id: series.slots[FEB_26], blocked: true });
    expect(await act('reserve', { invitee_id: other, slot_id: series.slots[FEB_26] })).toEqual(
      refused(409, 'slot_blocked'),
    );
  });

  it('cannot cross into another series', async () => {
    const [{ id }, other] = [await invited(), await createSeries()];
    expect(await act('reserve', { invitee_id: id, slot_id: other.slots[FEB_19] })).toEqual(
      refused(404, 'not_found'),
    );
  });

  it('are confirmed and cancelled, also after the deadline and once archived', async () => {
    const { series, id, token } = await invited();
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('save_series', { series_id: series.id, deadline_local: '2026-01-01T09:00' });
    await act('archive_series', { series_id: series.id, archived: true });

    for (let click = 0; click < 2; click++) {
      const { status, body } = await act('confirm', { booking_id });
      expect(status).toBe(200);
      expect(person(body, id).status).toBe('confirmed');
    }
    expect((await open(token)).body).toMatchObject({
      read_only: true,
      booking: { status: 'confirmed' },
    });
    const { body } = await act('cancel', { booking_id });
    expect(slot(body, FEB_19).booking).toBeNull();
    expect(person(body, id).status).toBe('invited');
    expect(await act('confirm', { booking_id })).toEqual(refused(409, 'booking_changed'));
  });

  it('are not confirmed for a date the speaker has just left', async () => {
    const { series, token } = await invited();
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await call('change-booking', { token, slot_id: series.slots[FEB_26] });
    expect(await act('confirm', { booking_id })).toEqual(refused(409, 'booking_changed'));
  });

  it.each(['invited', 'declined'])(
    'move to someone else, and the previous speaker becomes %s',
    async (previous_becomes) => {
      const { series, id, token } = await invited();
      const next = await addInvitee(organizer.jwt, series.id);
      const booking_id = await booked(series.id, token, series.slots[FEB_19]);
      await act('confirm', { booking_id });
      const { body } = await act('reassign', { booking_id, invitee_id: next, previous_becomes });
      expect(slot(body, FEB_19).booking).toMatchObject({ status: 'reserved', invitee_id: next });
      expect(person(body, id).status).toBe(previous_becomes);
      expect((await open(token)).body.booking).toBeNull();
    },
  );

  it('stay as they are when the new speaker already has a date', async () => {
    const { series, id, token } = await invited();
    const next = await addInvitee(organizer.jwt, series.id);
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('reserve', { invitee_id: next, slot_id: series.slots[FEB_26] });
    const before = await dashboard(series.id);
    expect(
      await act('reassign', { booking_id, invitee_id: next, previous_becomes: 'invited' }),
    ).toEqual(refused(409, 'already_booked'));
    expect(await dashboard(series.id)).toEqual(before);
    expect(
      await act('reassign', { booking_id, invitee_id: id, previous_becomes: 'invited' }),
    ).toEqual(refused(400, 'invalid_request'));
  });

  it('have one winner when an organizer and a speaker want the same date', async () => {
    for (let round = 0; round < 6; round++) {
      await resetRateLimits();
      const { series, token } = await invited();
      const other = await addInvitee(organizer.jwt, series.id);
      const slot_id = series.slots[FEB_19];
      const results = await Promise.all([
        book(token, slot_id),
        act('reserve', { invitee_id: other, slot_id }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    }
  });

  it('survive speakers switching while the organizer confirms, cancels and reassigns', async () => {
    const { series, token } = await invited();
    const others = [
      await addInvitee(organizer.jwt, series.id),
      await addInvitee(organizer.jwt, series.id),
    ];
    const tokens = [
      token,
      ...(await Promise.all(others.map((id) => issueLink(organizer.jwt, id)))),
    ];
    const dates = [FEB_19, FEB_26, MAR_5].map((date) => series.slots[date]);
    for (let round = 0; round < 6; round++) {
      await resetRateLimits();
      const { slots } = await dashboard(series.id);
      const bookings = slots.flatMap((s) => (s.booking ? [s.booking.id] : []));
      const results = await Promise.all([
        ...tokens.map((t, i) => book(t, dates[(i + round) % 3])),
        ...tokens.map((t, i) => call('change-booking', { token: t, slot_id: dates[(i + 1) % 3] })),
        ...bookings.map((booking_id, i) => act(i % 2 ? 'confirm' : 'cancel', { booking_id })),
        act('add_slot', { series_id: series.id, date: `2029-01-0${round + 1}` }),
        act('set_hold', { invitee_id: others[0], on_hold: round % 2 === 0 }),
      ]);
      // A deadlock or an unexpected constraint error would surface as a 500.
      expect(results.map((r) => r.status)).not.toContain(500);
      const { rows } = await db().query(
        `select 1 from public.bookings where series_id = $1 and status <> 'cancelled'
         group by slot_id having count(*) > 1`,
        [series.id],
      );
      expect(rows).toEqual([]);
    }
  });
});

describe('requests from confirmed speakers', () => {
  async function asked(body: object) {
    const { series, id, token } = await invited();
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('confirm', { booking_id });
    await call('request-change', { token, ...body });
    const { requests } = await dashboard(series.id);
    expect(requests).toHaveLength(1);
    return { series, id, token, booking_id, request: requests[0] };
  }

  it('move the visit to the date they asked for, to be confirmed again', async () => {
    const { series, id, token, request } = await asked({ type: 'change', message: 'Travel' });
    expect(request).toMatchObject({ type: 'change', message: 'Travel', date: FEB_19 });
    expect(await act('resolve_request', { request_id: request.id, approve: true })).toEqual(
      refused(400, 'invalid_request'),
    );
    const { body } = await act('resolve_request', {
      request_id: request.id,
      approve: true,
      slot_id: series.slots[MAR_5],
    });
    expect(body.requests).toEqual([]);
    expect(slot(body, FEB_19).booking).toBeNull();
    expect(slot(body, MAR_5).booking).toMatchObject({ status: 'reserved', invitee_id: id });
    expect((await open(token)).body).toMatchObject({
      booking: { date: MAR_5, status: 'reserved' },
      pending_request: null,
    });
  });

  it('stay pending when the date asked for has gone', async () => {
    const { series, id, token } = await invited();
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('confirm', { booking_id });
    await call('request-change', {
      token,
      type: 'change',
      preferred_slot_id: series.slots[MAR_5],
    });
    const other = await addInvitee(organizer.jwt, series.id);
    await act('reserve', { invitee_id: other, slot_id: series.slots[MAR_5] });
    const [request] = (await dashboard(series.id)).requests;
    expect(request.preferred_date).toBe(MAR_5);
    expect(await act('resolve_request', { request_id: request.id, approve: true })).toEqual(
      refused(409, 'slot_taken'),
    );
    const after = await dashboard(series.id);
    expect(after.requests).toHaveLength(1);
    expect(slot(after, FEB_19).booking).toMatchObject({ id: booking_id, status: 'confirmed' });
    expect(person(after, id).status).toBe('confirmed');
    expect((await open(token)).body.pending_request).not.toBeNull();

    // Once it is free again, approving takes the date the speaker asked for.
    await act('cancel', { booking_id: slot(after, MAR_5).booking!.id });
    const { body } = await act('resolve_request', { request_id: request.id, approve: true });
    expect(slot(body, MAR_5).booking).toMatchObject({ invitee_id: id, status: 'reserved' });
  });

  it('free the date when a cancellation is approved', async () => {
    const { id, token, request } = await asked({ type: 'decline', message: 'Unwell' });
    const { body } = await act('resolve_request', { request_id: request.id, approve: true });
    expect(slot(body, FEB_19).booking).toBeNull();
    expect(person(body, id).status).toBe('declined');
    expect((await open(token)).body.invitation_status).toBe('declined');
    expect(await act('resolve_request', { request_id: request.id, approve: false })).toEqual(
      refused(409, 'booking_changed'),
    );
  });

  it('change nothing when denied, and another can be sent', async () => {
    const { id, token, request } = await asked({ type: 'decline' });
    const { body } = await act('resolve_request', { request_id: request.id, approve: false });
    expect(body.requests).toEqual([]);
    expect(person(body, id).status).toBe('confirmed');
    const again = await call('request-change', { token, type: 'change' });
    expect(again.body.pending_request).toMatchObject({ type: 'change' });
  });

  it('are closed when the organizer cancels the booking directly', async () => {
    const { series, booking_id, request } = await asked({ type: 'change' });
    await act('cancel', { booking_id });
    expect((await dashboard(series.id)).requests).toEqual([]);
    const { rows } = await db().query('select status from public.change_requests where id = $1', [
      request.id,
    ]);
    expect(rows).toEqual([{ status: 'closed' }]);
  });
});

describe('series', () => {
  it('can be created with everything empty, and used', async () => {
    const { status, body } = await act('save_series');
    expect(status).toBe(200);
    expect(body.series).toMatchObject({
      title: null,
      welcome: null,
      location: null,
      contact: null,
      booking_deadline: null,
      deadline_local: null,
      timezone: 'America/New_York',
      archived_at: null,
    });
    const { slots } = (await act('add_slot', { series_id: body.series.id, date: '2027-09-10' }))
      .body;
    const id = await addInvitee(organizer.jwt, body.series.id);
    const token = await issueLink(organizer.jwt, id);
    expect((await book(token, slots[0].id)).status).toBe(200);
    expect((await dashboard(body.series.id)).all_series).toContainEqual({
      id: body.series.id,
      title: null,
      archived: false,
      first_date: '2027-09-10',
      last_date: '2027-09-10',
    });
  });

  it('keep their settings, with the deadline on their own clock', async () => {
    const series = await createSeries();
    const { title, welcome, location, contact } = ALL_FILLED;
    const text = { title, welcome, location, contact };
    const save = (args: object) => act('save_series', { series_id: series.id, ...args });

    const filled = await save({ ...text, deadline_local: '2027-01-15T17:00' });
    expect(filled.body.series).toMatchObject({
      ...text,
      booking_deadline: '2027-01-15T22:00:00+00:00',
      deadline_local: '2027-01-15T17:00',
    });
    const moved = await save({
      ...text,
      deadline_local: '2027-01-15T17:00',
      timezone: 'Europe/Berlin',
    });
    expect(moved.body.series.booking_deadline).toBe('2027-01-15T16:00:00+00:00');
    const cleared = await save({ title: ' ', deadline_local: '' });
    expect(cleared.body.series).toMatchObject({ title: null, booking_deadline: null });
  });

  it('open read-only when archived and fully again when reopened', async () => {
    const { series, token } = await invited();
    const archive = (archived: boolean) =>
      act('archive_series', { series_id: series.id, archived });
    await archive(true);
    expect((await open(token)).body.read_only).toBe(true);
    expect((await act('export', { series_id: series.id })).status).toBe(200);
    await archive(false);
    expect((await book(token, series.slots[FEB_19])).status).toBe(200);
  });
});

describe('export', () => {
  it('has a row for every date, then one for everyone without a date', async () => {
    const { series, token } = await invited({ name: 'Booked Person', email: 'b@example.edu' });
    const booking_id = await booked(series.id, token, series.slots[FEB_26]);
    await act('confirm', { booking_id });
    await act('block_slot', { slot_id: series.slots[MAR_5], blocked: true });
    await addInvitee(organizer.jwt, series.id, { name: 'Waiting Person', nomination_rank: '3' });

    const { body } = await act<{ rows: ExportRow[] }>('export', { series_id: series.id });
    expect(body.rows.map((r) => [r.date, r.slot_status, r.booking_status, r.name])).toEqual([
      [FEB_19, 'open', null, null],
      [FEB_26, 'open', 'confirmed', 'Booked Person'],
      [MAR_5, 'blocked', null, null],
      [null, null, null, 'Waiting Person'],
    ]);
    expect(body.rows[1]).toMatchObject({ email: 'b@example.edu', invitation_status: 'confirmed' });
    expect(body.rows[1].confirmed_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    expect(body.rows[3]).toMatchObject({ nomination_rank: 3, invitation_status: 'not_invited' });
  });
});

describe('activity', () => {
  /** Without the changes to who is an organizer, which every series shows. */
  const entries = async (series_id: string) =>
    (await act<{ entries: ActivityEntry[] }>('activity', { series_id })).body.entries.filter(
      ({ action }) => !action.startsWith('organizer.'),
    );

  it('says who did what, for organizers and speakers', async () => {
    const { series, token } = await invited({ name: 'Logged Person' });
    const booking_id = await booked(series.id, token, series.slots[FEB_19]);
    await act('confirm', { booking_id });
    const log = await entries(series.id);
    expect(log.map(({ action, organizer: by, speaker }) => [action, by ?? speaker])).toEqual([
      ['booking.confirmed', organizer.email],
      ['booking.reserved', 'Logged Person'],
      ['link.revealed', organizer.email],
      ['link.created', organizer.email],
      ['invitee.added', organizer.email],
    ]);
    expect(log[0]).toMatchObject({ person: 'Logged Person', date: FEB_19 });
  });

  it('can be deleted only once the series is archived', async () => {
    const [{ series }, other] = [await invited(), await invited()];
    const wipe = () => act('delete_activity', { series_id: series.id });
    expect(await wipe()).toEqual(refused(409, 'not_archived'));
    await act('archive_series', { series_id: series.id, archived: true });
    expect((await wipe()).status).toBe(200);
    expect((await entries(series.id)).map(({ action }) => action)).toEqual(['activity.deleted']);
    expect((await entries(other.series.id)).length).toBeGreaterThan(1);
  });
});

describe('organizers', () => {
  it('are attached from existing accounts only, and cannot remove themselves', async () => {
    const add = (email: string) => act<{ organizers: Organizer[] }>('add_organizer', { email });
    expect(await add('nobody@example.org')).toEqual(refused(404, 'no_such_account'));

    const newcomer = await createAccount();
    const { body } = await add(newcomer.email.toUpperCase());
    expect(body.organizers).toContainEqual(expect.objectContaining({ email: newcomer.email }));
    expect((await admin(newcomer.jwt, 'dashboard')).status).toBe(200);
    expect(await add(newcomer.email)).toEqual(refused(409, 'already_organizer'));

    const me = body.organizers.find(({ is_you }) => is_you)!;
    expect(me.email).toBe(organizer.email);
    expect(await act('remove_organizer', { organizer_id: me.id })).toEqual(
      refused(400, 'invalid_request'),
    );
  });
});
