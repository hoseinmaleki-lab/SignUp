import type { Session } from '../../supabase/functions/_shared/contract.ts';
import type { FailureCode } from '../api.ts';
import { formatDate } from '../dates.ts';

export interface Notice {
  title: string;
  description: string;
}

/** Says what went wrong and what to do next. `date` is the one the speaker asked for. */
export function noticeFor(code: FailureCode, date: string | null, session: Session): Notice {
  const kept = session.booking && formatDate(session.booking.date);
  switch (code) {
    case 'slot_taken':
      return {
        title: date ? `${formatDate(date)} was just taken` : 'That date was just taken',
        description: kept
          ? `You still have ${kept}. The dates below are up to date.`
          : 'Another speaker reserved it first. The dates below are up to date.',
      };
    case 'already_booked':
      return {
        title: 'You already have a date',
        description: 'It was reserved with this link, perhaps in another window.',
      };
    case 'change_requires_organizer':
      return {
        title: 'Your visit is already confirmed',
        description: 'The organizer has confirmed it, so any change now goes through them.',
      };
    case 'booking_closed':
      return {
        title: 'That did not go through',
        description: 'This is no longer open. The page now shows what is.',
      };
    case 'rate_limited':
      return {
        title: 'Too many tries in a short time',
        description: 'Wait ten minutes, then try again.',
      };
    default:
      return {
        title: 'That did not go through',
        description: 'Check your connection and try again.',
      };
  }
}
