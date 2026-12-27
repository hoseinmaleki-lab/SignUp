import { describe, expect, it } from 'vitest';
import { describeActivity } from '../../src/admin/activityText.ts';
import { emailDraft, invitationUrl } from '../../src/admin/emailDraft.ts';
import { seriesLabel } from '../../src/admin/summary.ts';
import type {
  ActivityEntry,
  AdminSeries,
  AdminSlot,
} from '../../supabase/functions/_shared/admin-contract.ts';

const EMPTY = {
  id: 'series',
  title: null,
  welcome: null,
  location: null,
  contact: null,
  booking_deadline: null,
  timezone: 'America/New_York',
  archived_at: null,
} as AdminSeries;
const SLOTS = [
  { id: '1', date: '2027-02-19', status: 'open', booking: null },
  { id: '2', date: '2027-02-26', status: 'blocked', booking: null },
  { id: '3', date: '2027-03-05', status: 'open', booking: null },
] as AdminSlot[];
const URL = 'https://example.test/SignUp/#/i/token';

describe('email draft', () => {
  it('reads naturally when all five series fields are empty', () => {
    expect(emailDraft('Avery Example', URL, EMPTY, SLOTS)).toEqual({
      subject: 'Invitation to choose a date',
      body: `Dear Avery Example,

You are invited to select a date.

Please open this private link (do not forward it):
${URL}

The dates are:
- Friday, February 19
- Friday, March 5

Thank you.`,
    });
  });

  it('uses the title, deadline and contact when they are set', () => {
    const series = {
      ...EMPTY,
      title: 'Finance Seminar',
      contact: 'seminars@example.edu',
      booking_deadline: '2027-01-15T22:00:00Z',
      welcome: 'Hello there',
      location: '100 Example Hall',
    };
    const { subject, body } = emailDraft('Avery Example', URL, series, []);
    expect(subject).toBe('Invitation: Finance Seminar');
    expect(body).toBe(`Dear Avery Example,

You are invited to select a date for Finance Seminar.

Please open this private link (do not forward it):
${URL}

Please respond by January 15, 2027 at 5:00 PM EST.

If you have questions, contact seminars@example.edu.

Thank you,
seminars@example.edu`);
  });

  it('puts the token after the hash, where hosts and referrers never see it', () => {
    expect(new globalThis.URL(invitationUrl('abc')).hash).toBe('#/i/abc');
  });
});

describe('series label', () => {
  const dates = { id: '1', archived: false, first_date: '2027-02-19', last_date: '2027-04-16' };
  it('falls back to the dates, then to a plain name', () => {
    expect(seriesLabel({ ...dates, title: 'Spring' })).toBe('Spring');
    expect(seriesLabel({ ...dates, title: null }).replace(/\s/g, ' ')).toBe(
      'Feb 19 – Apr 16, 2027',
    );
    expect(seriesLabel({ ...dates, title: null, first_date: null, last_date: null })).toBe(
      'New series',
    );
  });
});

describe('activity', () => {
  const entry = {
    id: 1,
    created_at: '2027-01-01T00:00:00Z',
    action: 'booking.reserved',
    organizer: null,
    speaker: 'Avery Example',
    person: 'Avery Example',
    date: '2027-02-19',
    metadata: {},
  } as ActivityEntry;

  it('tells a speaker from an organizer acting for them', () => {
    expect(describeActivity(entry)).toBe('Avery Example reserved Friday, February 19');
    expect(describeActivity({ ...entry, organizer: 'org@example.edu', speaker: null })).toBe(
      'org@example.edu reserved Friday, February 19 for Avery Example',
    );
  });

  it('still reads once the person and the date are gone', () => {
    const gone = {
      ...entry,
      organizer: 'org@example.edu',
      speaker: null,
      person: null,
      date: null,
    };
    expect(describeActivity({ ...gone, action: 'booking.cancelled' })).toBe(
      'org@example.edu cancelled someone since removed on a date since removed',
    );
  });
});
