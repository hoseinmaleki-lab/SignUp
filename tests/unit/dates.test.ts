import { describe, expect, it } from 'vitest';
import { datesHeading, formatDate, formatMoment } from '../../src/dates.ts';

describe('dates', () => {
  it('names the calendar day whatever zone the browser is in', () => {
    expect(formatDate('2027-02-19')).toBe('Friday, February 19');
    expect(formatDate('2027-04-16', true)).toBe('Friday, April 16, 2027');
  });

  it('shows the deadline in the seminar time zone, in winter and summer', () => {
    expect(formatMoment('2027-01-15T22:00:00Z', 'America/New_York')).toBe(
      'January 15, 2027 at 5:00 PM EST',
    );
    expect(formatMoment('2027-07-15T21:00:00Z', 'America/New_York')).toBe(
      'July 15, 2027 at 5:00 PM EDT',
    );
  });

  it('puts every year of the series in the heading once', () => {
    expect(datesHeading([{ date: '2027-02-19' }, { date: '2027-02-26' }])).toBe('Dates in 2027');
    expect(datesHeading([{ date: '2027-12-03' }, { date: '2028-01-07' }])).toBe(
      'Dates in 2027 and 2028',
    );
    expect(datesHeading([])).toBe('Dates');
  });
});
