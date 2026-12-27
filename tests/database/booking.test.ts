import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_EMPTY,
  ALL_FILLED,
  archiveSeries,
  call,
  closeDb,
  confirmBooking,
  createSeries,
  db,
  expireInvitation,
  mint,
  passDeadline,
  putOnHold,
  resetRateLimits,
  revokeInvitation,
} from '../support.ts';

const [FEB_19, FEB_26, MAR_5] = ['2027-02-19', '2027-02-26', '2027-03-05'];
const book = (token: string, slot_id: string) => call('book', { token, slot_id });

async function activeBookings(seriesId: string) {
  const { rows } = await db().query<{ slot_id: string; invitee_id: string }>(
    `select slot_id, invitee_id from public.bookings
     where series_id = $1 and status in ('reserved', 'confirmed')`,
    [seriesId],
  );
  return rows;
}

beforeEach(resetRateLimits);
afterAll(closeDb);

describe('seed', () => {
  it('has the seven public dates, no invitees and no required series text', async () => {
    const { rows } = await db().query<{ dates: string[]; text: string | null }>(
      `select array_agg(sl.date::text order by sl.date) as dates,
              max(concat(s.title, s.welcome, s.location, s.contact, s.booking_deadline)) as text
       from (select * from public.series order by created_at limit 1) s
       join public.slots sl on sl.series_id = s.id`,
    );
    expect(rows[0].dates).toEqual([
      '2027-02-19',
      '2027-02-26',
      '2027-03-05',
      '2027-03-12',
      '2027-03-26',
      '2027-04-02',
      '2027-04-16',
    ]);
    expect(rows[0].text).toBe('');
  });
});

describe('booking', () => {
  it.each([
    ['all five series fields empty', ALL_EMPTY],
    ['all five series fields filled', ALL_FILLED],
    ['blank strings in the series fields', { title: ' ', welcome: '', location: ' ', contact: '' }],
  ])('works with %s', async (_label, text) => {
    const series = await createSeries(text);
    const { token } = await mint(series.id);

    const opened = await call('invite-session', { token });
    expect(opened.status).toBe(200);
    expect(opened.body.read_only).toBe(false);
    expect(opened.body.booking).toBeNull();
    expect(opened.body.series.title).toBe(text === ALL_FILLED ? ALL_FILLED.title : null);
    expect(opened.body.series.contact).toBe(text === ALL_FILLED ? ALL_FILLED.contact : null);

    const booked = await book(token, series.slots[FEB_26]);
    expect(booked.status).toBe(200);
    expect(booked.body.booking).toEqual({
      slot_id: series.slots[FEB_26],
      date: FEB_26,
      status: 'reserved',
    });
    expect(booked.body.invitation_status).toBe('reserved');
  });

  it('treats a repeat of the same request as success', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const results = await Promise.all([1, 2, 3].map(() => book(token, series.slots[FEB_19])));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await activeBookings(series.id)).toHaveLength(1);
  });

  it('refuses a second date for the same speaker', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    await book(token, series.slots[FEB_19]);
    const second = await book(token, series.slots[FEB_26]);
    expect(second).toEqual({ status: 409, body: { error: 'already_booked' } });
  });

  it('refuses a date from another series, and unknown dates', async () => {
    const [mine, other] = [await createSeries(), await createSeries()];
    const { token } = await mint(mine.id);
    for (const slot of [other.slots[FEB_19], crypto.randomUUID()]) {
      expect(await book(token, slot)).toEqual({ status: 400, body: { error: 'invalid_request' } });
    }
  });

  it('refuses a blocked date', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    await db().query(`update public.slots set status = 'blocked' where id = $1`, [
      series.slots[FEB_19],
    ]);
    const { body } = await call('invite-session', { token });
    expect(body.dates.map((d) => d.status)).toEqual(['unavailable', 'available', 'available']);
    expect(await book(token, series.slots[FEB_19])).toEqual({
      status: 403,
      body: { error: 'booking_closed' },
    });
  });
});

describe('the personal link', () => {
  const INVALID = { status: 401, body: { error: 'invalid_invitation' } };
  const CLOSED = { status: 403, body: { error: 'booking_closed' } };

  async function openTwice(token: string) {
    await call('invite-session', { token });
    const { status, body } = await call('invite-session', { token });
    expect(status).toBe(200);
    return body;
  }

  it('keeps opening before and after a reservation, a switch, a confirmation', async () => {
    const series = await createSeries();
    const { token, inviteeId } = await mint(series.id);
    expect((await openTwice(token)).invitation_status).toBe('invited');

    await book(token, series.slots[FEB_19]);
    expect((await openTwice(token)).booking).toMatchObject({ date: FEB_19, status: 'reserved' });

    await call('change-booking', { token, slot_id: series.slots[MAR_5] });
    expect((await openTwice(token)).booking).toMatchObject({ date: MAR_5, status: 'reserved' });

    await confirmBooking(inviteeId);
    expect((await openTwice(token)).booking).toMatchObject({ date: MAR_5, status: 'confirmed' });
  });

  it('keeps opening after a decline, and can be used to choose again', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    await call('decline', { token, comment: 'Away that term' });
    const session = await openTwice(token);
    expect(session).toMatchObject({
      invitation_status: 'declined',
      booking: null,
      read_only: false,
    });

    expect((await book(token, series.slots[FEB_26])).status).toBe(200);
    const again = await openTwice(token);
    expect(again.invitation_status).toBe('reserved');
    expect(again.booking?.date).toBe(FEB_26);
  });

  it.each([
    ['the deadline passes', passDeadline],
    ['the series is archived', archiveSeries],
  ])('opens read-only after %s', async (_label, close) => {
    const series = await createSeries();
    const [booked, waiting] = [await mint(series.id), await mint(series.id)];
    await book(booked.token, series.slots[FEB_19]);
    await close(series.id);

    const session = await openTwice(booked.token);
    expect(session.read_only).toBe(true);
    expect(session.booking?.date).toBe(FEB_19);
    expect((await openTwice(waiting.token)).read_only).toBe(true);

    expect(await book(waiting.token, series.slots[FEB_26])).toEqual(CLOSED);
    expect(
      await call('change-booking', { token: booked.token, slot_id: series.slots[FEB_26] }),
    ).toEqual(CLOSED);
    expect(await call('decline', { token: booked.token })).toEqual(CLOSED);
  });

  it('opens read-only while its owner is on hold', async () => {
    const series = await createSeries();
    const { token, inviteeId } = await mint(series.id);
    await putOnHold(inviteeId);
    // The hold itself is the organizer's business, so the response does not name it.
    expect(await openTwice(token)).toMatchObject({
      read_only: true,
      invitation_status: 'invited',
      booking: null,
    });
    expect(await book(token, series.slots[FEB_19])).toEqual(CLOSED);
    expect(await call('decline', { token })).toEqual(CLOSED);
  });

  it.each([
    ['expired', expireInvitation],
    ['revoked', revokeInvitation],
  ])('stops working once it is %s', async (_label, end) => {
    const series = await createSeries();
    const { token, invitationId } = await mint(series.id);
    await book(token, series.slots[FEB_19]);
    await end(invitationId);

    expect(await call('invite-session', { token })).toEqual(INVALID);
    expect(await book(token, series.slots[FEB_19])).toEqual(INVALID);
    expect(await call('change-booking', { token, slot_id: series.slots[FEB_26] })).toEqual(INVALID);
    expect(await call('decline', { token })).toEqual(INVALID);
  });

  it('lasts six months by default, or to the end of the last date if that is later', async () => {
    const isoDate = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const [near, far, extended] = [isoDate(30), isoDate(300), isoDate(400)];

    const expiry = async (invitationId: string) => {
      const { rows } = await db().query<{ six_months: boolean; last_day: string }>(
        `select expires_at = created_at + interval '6 months' as six_months,
                (expires_at at time zone 'America/New_York' - interval '1 second')::date::text
                  as last_day
         from public.invitations where id = $1`,
        [invitationId],
      );
      return rows[0];
    };

    const soon = await createSeries({}, [near]);
    expect((await expiry((await mint(soon.id)).invitationId)).six_months).toBe(true);

    const later = await createSeries({}, [near, far]);
    const [live, expired] = [await mint(later.id), await mint(later.id)];
    expect((await expiry(live.invitationId)).last_day).toBe(far);

    await expireInvitation(expired.invitationId);
    await db().query('insert into public.slots (series_id, date) values ($1, $2)', [
      later.id,
      extended,
    ]);
    expect((await expiry(live.invitationId)).last_day).toBe(extended);
    expect(await call('invite-session', { token: expired.token })).toEqual(INVALID);
  });
});

describe('concurrency', () => {
  it('gives a contested date to exactly one speaker', async () => {
    const series = await createSeries();
    const speakers = await Promise.all(Array.from({ length: 12 }, () => mint(series.id)));
    const results = await Promise.all(speakers.map((s) => book(s.token, series.slots[FEB_19])));

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const losers = results.filter((r) => r.status !== 200);
    expect(losers).toHaveLength(11);
    for (const loser of losers) {
      expect(loser).toEqual({ status: 409, body: { error: 'slot_taken' } });
    }
    expect(await activeBookings(series.id)).toHaveLength(1);
  });

  it('gives a speaker who asks for several dates at once only one', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const results = await Promise.all(Object.values(series.slots).map((id) => book(token, id)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await activeBookings(series.id)).toHaveLength(1);
  });

  it('keeps both dates when two speakers try to swap', async () => {
    const series = await createSeries();
    const [a, b] = [await mint(series.id), await mint(series.id)];
    await book(a.token, series.slots[FEB_19]);
    await book(b.token, series.slots[FEB_26]);

    const results = await Promise.all([
      call('change-booking', { token: a.token, slot_id: series.slots[FEB_26] }),
      call('change-booking', { token: b.token, slot_id: series.slots[FEB_19] }),
    ]);
    expect(results.map((r) => r.body.error)).toEqual(['slot_taken', 'slot_taken']);
    expect(await activeBookings(series.id)).toHaveLength(2);
  });

  it('enforces both rules in the database itself, whatever the caller does', async () => {
    const series = await createSeries();
    const [a, b] = [await mint(series.id), await mint(series.id)];
    const insert = (slot: string, invitee: string) =>
      db().query(
        'insert into public.bookings (series_id, slot_id, invitee_id) values ($1, $2, $3)',
        [series.id, slot, invitee],
      );
    await insert(series.slots[FEB_19], a.inviteeId);
    await expect(insert(series.slots[FEB_19], b.inviteeId)).rejects.toThrow(
      'bookings_one_active_per_slot',
    );
    await expect(insert(series.slots[FEB_26], a.inviteeId)).rejects.toThrow(
      'bookings_one_active_per_invitee',
    );
  });
});

describe('changing and declining', () => {
  it('moves a reservation in one step and frees the old date', async () => {
    const series = await createSeries();
    const [a, b] = [await mint(series.id), await mint(series.id)];
    await book(a.token, series.slots[FEB_19]);

    const moved = await call('change-booking', { token: a.token, slot_id: series.slots[MAR_5] });
    expect(moved.body.booking?.date).toBe(MAR_5);
    expect((await book(b.token, series.slots[FEB_19])).status).toBe(200);
  });

  it('keeps the old date when the new one is taken', async () => {
    const series = await createSeries();
    const [a, b] = [await mint(series.id), await mint(series.id)];
    await book(a.token, series.slots[FEB_19]);
    await book(b.token, series.slots[FEB_26]);

    const result = await call('change-booking', { token: a.token, slot_id: series.slots[FEB_26] });
    expect(result).toEqual({ status: 409, body: { error: 'slot_taken' } });
    const { body } = await call('invite-session', { token: a.token });
    expect(body.booking?.date).toBe(FEB_19);
  });

  it('refuses to change when there is nothing booked', async () => {
    const series = await createSeries();
    const { token } = await mint(series.id);
    const result = await call('change-booking', { token, slot_id: series.slots[FEB_19] });
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it.each([
    ['with a comment', 'Travelling that month', 'Travelling that month'],
    ['without a comment', undefined, null],
  ])('declines a reservation %s and frees the date', async (_label, comment, stored) => {
    const series = await createSeries();
    const [a, b] = [await mint(series.id), await mint(series.id)];
    await book(a.token, series.slots[FEB_19]);

    const declined = await call('decline', { token: a.token, comment });
    expect(declined.body.invitation_status).toBe('declined');
    expect(declined.body.booking).toBeNull();

    const { rows } = await db().query(
      'select declined_comment from public.invitations where id = $1',
      [a.invitationId],
    );
    expect(rows[0].declined_comment).toBe(stored);
    expect((await book(b.token, series.slots[FEB_19])).status).toBe(200);
    expect((await call('decline', { token: a.token })).status).toBe(200);
  });

  it('leaves a confirmed date alone until the organizer acts', async () => {
    const series = await createSeries();
    const { token, inviteeId } = await mint(series.id);
    await book(token, series.slots[FEB_19]);
    await confirmBooking(inviteeId);

    const refused = { status: 409, body: { error: 'change_requires_organizer' } };
    expect(await book(token, series.slots[FEB_26])).toEqual(refused);
    expect(await call('change-booking', { token, slot_id: series.slots[FEB_26] })).toEqual(refused);
    expect(await call('decline', { token })).toEqual(refused);

    const asked = await call('request-change', {
      token,
      type: 'change',
      message: 'A teaching clash',
      preferred_slot_id: series.slots[MAR_5],
    });
    expect(asked.status).toBe(200);
    expect(asked.body.booking).toMatchObject({ date: FEB_19, status: 'confirmed' });
    expect(asked.body.pending_request).toEqual({ type: 'change', preferred_date: MAR_5 });
    expect(asked.body.dates.map((d) => d.status)).toEqual(['reserved', 'available', 'available']);

    // A second request waits for the first one, so the organizer sees one at a time.
    const again = await call('request-change', { token, type: 'decline' });
    expect(again.body.pending_request).toEqual({ type: 'change', preferred_date: MAR_5 });
    const { rows } = await db().query(
      'select type, message, status from public.change_requests where invitee_id = $1',
      [inviteeId],
    );
    expect(rows).toEqual([{ type: 'change', message: 'A teaching clash', status: 'pending' }]);
  });

  it('takes requests only for a confirmed visit, and only valid ones', async () => {
    const invalid = { status: 400, body: { error: 'invalid_request' } };
    const series = await createSeries();
    const other = await createSeries();
    const { token, inviteeId } = await mint(series.id);
    expect(await call('request-change', { token, type: 'decline' })).toEqual(invalid);
    await book(token, series.slots[FEB_19]);
    expect(await call('request-change', { token, type: 'decline' })).toEqual(invalid);

    await confirmBooking(inviteeId);
    for (const body of [
      {},
      { type: 'cancel' },
      { type: 'change', preferred_slot_id: 'not-a-slot' },
      { type: 'change', preferred_slot_id: series.slots[FEB_19] },
      { type: 'change', preferred_slot_id: other.slots[FEB_26] },
      { type: 'decline', preferred_slot_id: series.slots[FEB_26] },
    ]) {
      expect(await call('request-change', { token, ...body })).toEqual(invalid);
    }

    await passDeadline(series.id);
    expect(await call('request-change', { token, type: 'decline' })).toEqual({
      status: 403,
      body: { error: 'booking_closed' },
    });
  });
});
