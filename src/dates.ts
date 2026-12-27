/** `2027-02-19` becomes "Friday, February 19". The date has no time, so no zone may shift it. */
export function formatDate(date: string, withYear = false): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** A moment in the seminar's own time zone, such as "January 15, 2027 at 5:00 PM EST". */
export function formatMoment(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  }).format(new Date(iso));
}

/** "Dates in 2027", or "Dates in 2027 and 2028" when a series crosses a year. */
export function datesHeading(dates: { date: string }[]): string {
  const years = [...new Set(dates.map(({ date }) => date.slice(0, 4)))];
  return years.length === 0 ? 'Dates' : `Dates in ${years.join(' and ')}`;
}
