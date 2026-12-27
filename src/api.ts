import {
  type ErrorCode,
  isErrorCode,
  type RequestType,
  type Session,
} from '../supabase/functions/_shared/contract.ts';

export type FailureCode = ErrorCode | 'network_error';

export class ApiError extends Error {
  readonly code: FailureCode;

  constructor(code: FailureCode) {
    super(code);
    this.code = code;
  }
}

// The token travels in the body only. A URL would leave it in server logs.
async function post(endpoint: string, body: Record<string, unknown>): Promise<Session> {
  let response: Response;
  let result: unknown;
  try {
    response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify(body),
    });
    result = await response.json();
  } catch {
    throw new ApiError('network_error');
  }
  if (response.ok) return result as Session;

  const code = (result as { error?: unknown } | null)?.error;
  throw new ApiError(isErrorCode(code) ? code : 'server_error');
}

export const openSession = (token: string) => post('invite-session', { token });

export const book = (token: string, slotId: string) => post('book', { token, slot_id: slotId });

export const changeBooking = (token: string, slotId: string) =>
  post('change-booking', { token, slot_id: slotId });

export const decline = (token: string, comment: string) => post('decline', { token, comment });

export const requestChange = (
  token: string,
  type: RequestType,
  message: string,
  preferredSlotId: string | null,
) => post('request-change', { token, type, message, preferred_slot_id: preferredSlotId });
