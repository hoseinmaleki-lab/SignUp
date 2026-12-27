import type { AdminFailure } from './adminApi.ts';

/** What went wrong and what to do next. */
export const PROBLEM: Record<AdminFailure, string> = {
  not_signed_in: 'Your session has ended. Sign in again.',
  not_organizer: 'This account is not an organizer.',
  invalid_request: 'Something in that was not accepted. Check what you entered and try again.',
  not_found: 'That is no longer here. The page now shows what is.',
  rate_limited: 'That was a lot of changes in one minute. Wait a moment, then try again.',
  server_error: 'That did not go through. Try again in a moment.',
  network_error: 'That did not go through. Check your connection and try again.',
  date_exists: 'This series already has that date.',
  slot_has_booking: 'Someone has that date. Cancel or reassign their booking first.',
  slot_blocked: 'That date is blocked. Reopen it first.',
  slot_taken: 'Someone else has that date now. Choose another.',
  already_booked: 'That person already has a date in this series.',
  booking_changed: 'That booking changed in the meantime. The page now shows how it stands.',
  duplicate_email: 'Someone in this series already has that email.',
  import_has_errors: 'Some rows have problems, so nothing was imported.',
  link_exists: 'That person already has a link.',
  no_link: 'That person has no link right now.',
  link_not_stored:
    'This link still works, but no copy of it was kept, so it cannot be shown. Replace it to get one you can copy.',
  expiry_too_early: 'A link has to last until the last date of the series. Choose a later day.',
  not_archived: 'Archive the series before you delete its activity.',
  no_such_account: 'There is no confirmed account with that email. Create it in Supabase first.',
  already_organizer: 'That person is already an organizer.',
};
