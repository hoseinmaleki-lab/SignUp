import { AuthClient } from '@supabase/auth-js';
import {
  type AdminAction,
  type AdminErrorCode,
  isAdminErrorCode,
} from '../../supabase/functions/_shared/admin-contract.ts';

export type AdminFailure = AdminErrorCode | 'network_error';

export class AdminApiError extends Error {
  readonly code: AdminFailure;

  constructor(code: AdminFailure) {
    super(code);
    this.code = code;
  }
}

// The session lives in this tab only. Every site under the same github.io address shares
// localStorage, so an organizer's session does not belong there.
export const auth = new AuthClient({
  url: `${import.meta.env.VITE_SUPABASE_URL}/auth/v1`,
  headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
  storage: window.sessionStorage,
  storageKey: 'signup-organizer',
  detectSessionInUrl: false,
});

export async function callAdmin<T>(action: AdminAction, args: object = {}): Promise<T> {
  const { data } = await auth.getSession();
  if (!data.session) throw new AdminApiError('not_signed_in');

  let response: Response;
  let result: unknown;
  try {
    response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ action, ...args }),
    });
    result = await response.json();
  } catch {
    throw new AdminApiError('network_error');
  }
  if (response.ok) return result as T;
  const code = (result as { error?: unknown } | null)?.error;
  throw new AdminApiError(isAdminErrorCode(code) ? code : 'server_error');
}
