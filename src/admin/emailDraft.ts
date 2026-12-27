import type { AdminSeries, AdminSlot } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatDate, formatMoment } from '../dates.ts';

export function invitationUrl(token: string): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}#/i/${token}`;
}

/** The invitation as plain text. Whatever the series leaves empty leaves no trace here. */
export function emailDraft(name: string, url: string, series: AdminSeries, slots: AdminSlot[]) {
  const { title, contact, booking_deadline, timezone } = series;
  const dates = slots.filter(({ status }) => status === 'open').map(({ date }) => date);
  const spansYears = new Set(dates.map((date) => date.slice(0, 4))).size > 1;

  const paragraphs = [
    `Dear ${name},`,
    title ? `You are invited to select a date for ${title}.` : 'You are invited to select a date.',
    `Please open this private link (do not forward it):\n${url}`,
    dates.length > 0 &&
      `The dates are:\n${dates.map((date) => `- ${formatDate(date, spansYears)}`).join('\n')}`,
    booking_deadline && `Please respond by ${formatMoment(booking_deadline, timezone)}.`,
    contact && `If you have questions, contact ${contact}.`,
    contact ? `Thank you,\n${contact}` : 'Thank you.',
  ];
  return {
    subject: title ? `Invitation: ${title}` : 'Invitation to choose a date',
    body: paragraphs.filter(Boolean).join('\n\n'),
  };
}
