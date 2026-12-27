import { Button } from '@astryxdesign/core/Button';
import type { Session } from '@supabase/auth-js';
import { useEffect, useState } from 'react';
import { MessagePage } from '../MessagePage.tsx';
import { type AdminFailure, auth } from './adminApi.ts';
import { DashboardPage } from './DashboardPage.tsx';
import { PROBLEM } from './messages.ts';
import { SignIn } from './SignIn.tsx';

/** Signed out, signed in, or signed in to an account that is not an organizer. */
export default function AdminPage() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [failure, setFailure] = useState<AdminFailure | null>(null);

  useEffect(() => {
    const { data } = auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) setFailure(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  function signOut() {
    void auth.signOut({ scope: 'local' });
  }

  if (session === undefined) return <div className="min-h-dvh bg-scarlet" />;
  if (session === null) {
    return <SignIn note={failure === 'not_signed_in' ? PROBLEM.not_signed_in : undefined} />;
  }
  if (failure === 'not_organizer') {
    return (
      <MessagePage
        title="No access"
        action={<Button size="lg" label="Sign out" onClick={signOut} />}
      >
        You are signed in as {session.user.email}, which is not an organizer account. An organizer
        can add it under Settings.
      </MessagePage>
    );
  }
  return (
    <DashboardPage
      key={session.user.id}
      onSignOut={signOut}
      onLocked={(code) => {
        setFailure(code);
        if (code === 'not_signed_in') signOut();
      }}
    />
  );
}
