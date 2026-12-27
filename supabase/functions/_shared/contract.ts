// The speaker API contract, shared by the Edge Functions and the website.

export const ERROR_STATUS = {
  invalid_invitation: 401,
  invalid_request: 400,
  booking_closed: 403,
  slot_taken: 409,
  already_booked: 409,
  change_requires_organizer: 409,
  rate_limited: 429,
  server_error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export type DateStatus = 'available' | 'reserved' | 'unavailable';

/** What a speaker with a confirmed visit can ask the organizer for. */
export type RequestType = 'change' | 'decline';

export interface SeriesDate {
  id: string;
  /** Calendar date, `YYYY-MM-DD`, with no time or zone. */
  date: string;
  status: DateStatus;
}

export interface Session {
  series: {
    title: string | null;
    welcome: string | null;
    location: string | null;
    contact: string | null;
    booking_deadline: string | null;
    timezone: string;
  };
  /** The name is null once the organizer has removed this person's details. */
  invitee: { name: string | null };
  invitation_status: 'invited' | 'reserved' | 'confirmed' | 'declined';
  /** The deadline has passed, the series is archived, or the invitee is on hold. */
  read_only: boolean;
  dates: SeriesDate[];
  booking: { slot_id: string; date: string; status: 'reserved' | 'confirmed' } | null;
  pending_request: { type: RequestType; preferred_date: string | null } | null;
}

export const MAX_COMMENT_LENGTH = 1000;

/** 32 random bytes as unpadded base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value);
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_STATUS, value);
}
