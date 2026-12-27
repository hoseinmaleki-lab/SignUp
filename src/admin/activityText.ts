import type { ActivityEntry } from '../../supabase/functions/_shared/admin-contract.ts';
import { formatDate } from '../dates.ts';

/** One line of the log as a sentence. The names are the ones people have today. */
export function describeActivity(entry: ActivityEntry): string {
  const { action, metadata } = entry;
  const who = entry.organizer ?? entry.speaker ?? 'Someone since removed';
  const person = entry.person ?? 'someone since removed';
  const date = entry.date ? formatDate(entry.date) : 'a date since removed';
  const day = (value: unknown) => (typeof value === 'string' ? formatDate(value) : 'another date');

  switch (action) {
    case 'booking.reserved':
      return entry.organizer ? `${who} reserved ${date} for ${person}` : `${who} reserved ${date}`;
    case 'booking.changed':
      return `${who} switched to ${date}`;
    case 'booking.confirmed':
      return `${who} confirmed ${person} for ${date}`;
    case 'booking.cancelled':
      return `${who} cancelled ${person} on ${date}`;
    case 'booking.reassigned':
      return `${who} gave ${date} to ${person}`;
    case 'invitation.declined':
      return `${who} declined`;
    case 'change_request.created':
      return metadata.type === 'decline'
        ? `${who} asked to cancel`
        : `${who} asked for another date`;
    case 'change_request.approved':
      return `${who} approved the request from ${person}`;
    case 'change_request.denied':
      return `${who} turned down the request from ${person}`;
    case 'invitee.added':
      return `${who} added ${person}`;
    case 'invitee.updated': {
      const fields = Array.isArray(metadata.fields) ? metadata.fields : [];
      return fields.length > 0
        ? `${who} changed ${fields.join(', ').replaceAll('_', ' ')} for ${person}`
        : `${who} saved ${person} without changes`;
    }
    case 'invitee.removed':
      return `${who} removed someone and deleted their details`;
    case 'invitee.held':
      return `${who} put ${person} on hold`;
    case 'invitee.unheld':
      return `${who} took ${person} off hold`;
    case 'invitees.imported':
      return `${who} imported a list: ${metadata.added} added, ${metadata.updated} updated`;
    case 'link.created':
      return `${who} created a link for ${person}`;
    case 'link.revealed':
      return `${who} opened the link of ${person}`;
    case 'link.replaced':
      return `${who} replaced the link of ${person}`;
    case 'link.revoked':
      return `${who} revoked the link of ${person}`;
    case 'link.expiry_changed':
      return `${who} set the link of ${person} to end after ${day(metadata.expires_on)}`;
    case 'slot.added':
      return `${who} added ${date}`;
    case 'slot.moved':
      return `${who} moved ${day(metadata.from_date)} to ${date}`;
    case 'slot.blocked':
      return `${who} blocked ${date}`;
    case 'slot.reopened':
      return `${who} reopened ${date}`;
    case 'slot.removed':
      return `${who} removed ${date}`;
    case 'series.created':
      return `${who} created this series`;
    case 'series.updated':
      return `${who} changed the settings`;
    case 'series.archived':
      return `${who} archived this series`;
    case 'series.reopened':
      return `${who} reopened this series`;
    case 'records.exported':
      return `${who} exported the schedule`;
    case 'activity.deleted':
      return `${who} deleted the earlier activity`;
    case 'organizer.added':
      return `${who} made ${metadata.email} an organizer`;
    case 'organizer.removed':
      return `${who} removed ${metadata.email} as an organizer`;
    default:
      return `${who}: ${action}`;
  }
}
