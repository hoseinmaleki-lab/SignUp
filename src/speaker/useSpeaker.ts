import { useEffect, useState } from 'react';
import { isToken, type Session } from '../../supabase/functions/_shared/contract.ts';
import { ApiError, type FailureCode, openSession } from '../api.ts';

type State =
  | { phase: 'loading' }
  | { phase: 'failed'; code: FailureCode }
  | { phase: 'ready'; session: Session };

/** After these, what is on screen may be out of date, so the dates are fetched again. */
const STALE = new Set<FailureCode>([
  'slot_taken',
  'already_booked',
  'change_requires_organizer',
  'booking_closed',
  'invalid_request',
]);

const codeOf = (error: unknown): FailureCode =>
  error instanceof ApiError ? error.code : 'server_error';

/** Holds one speaker's session. The server decides everything; this only shows its answers. */
export function useSpeaker(token: string) {
  const [state, setState] = useState<State>(
    isToken(token) ? { phase: 'loading' } : { phase: 'failed', code: 'invalid_invitation' },
  );
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isToken(token)) return;
    let current = true;
    openSession(token).then(
      (session) => current && setState({ phase: 'ready', session }),
      (error) => current && setState({ phase: 'failed', code: codeOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [token, attempt]);

  function reload() {
    setState({ phase: 'loading' });
    setAttempt((n) => n + 1);
  }

  /** Runs one write. Resolves to null when it worked, or to the reason it did not. */
  async function act(write: () => Promise<Session>): Promise<FailureCode | null> {
    setBusy(true);
    try {
      setState({ phase: 'ready', session: await write() });
      return null;
    } catch (error) {
      const code = codeOf(error);
      if (code === 'invalid_invitation') setState({ phase: 'failed', code });
      if (STALE.has(code)) {
        // If this fails too, the message about the first problem is still the useful one.
        await openSession(token).then(
          (session) => setState({ phase: 'ready', session }),
          () => undefined,
        );
      }
      return code;
    } finally {
      setBusy(false);
    }
  }

  return { state, busy, act, reload };
}
