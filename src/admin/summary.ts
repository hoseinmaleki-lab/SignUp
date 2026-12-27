import type {
  Dashboard,
  InviteeStatus,
  SeriesSummary,
} from '../../supabase/functions/_shared/admin-contract.ts';

export const STATUS_LABEL: Record<InviteeStatus, string> = {
  not_invited: 'No link yet',
  invited: 'Invited',
  reserved: 'Reserved',
  confirmed: 'Confirmed',
  declined: 'Declined',
  on_hold: 'On hold',
};

/** The title, or the dates it spans, so that untitled series can be told apart. */
export function seriesLabel({ title, first_date, last_date }: SeriesSummary): string {
  if (title) return title;
  if (!first_date || !last_date) return 'New series';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatRange(new Date(first_date), new Date(last_date));
}

export function currentSeries({ all_series, series }: Dashboard): SeriesSummary {
  return all_series.find(({ id }) => id === series.id)!;
}

export function openSlots({ slots }: Dashboard) {
  return slots.filter(({ status, booking }) => status === 'open' && !booking);
}

export function countsOf(dashboard: Dashboard) {
  const { slots, invitees, requests } = dashboard;
  const withBooking = (status: string) =>
    slots.filter(({ booking }) => booking?.status === status).length;
  const withStatus = (status: InviteeStatus) =>
    invitees.filter((invitee) => invitee.status === status).length;
  return {
    dates: slots.length,
    open: openSlots(dashboard).length,
    reserved: withBooking('reserved'),
    confirmed: withBooking('confirmed'),
    outstanding: withStatus('invited'),
    onHold: withStatus('on_hold'),
    requests: requests.length,
  };
}
