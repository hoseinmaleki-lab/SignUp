import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useState } from 'react';
import { auth } from './adminApi.ts';

export function SignIn({ note }: { note?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState(note);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    setProblem(undefined);
    const { error } = await auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setProblem(
        error.status === 400
          ? 'That email and password do not match an account.'
          : error.status === 429
            ? 'Too many tries in a short time. Wait a few minutes, then try again.'
            : 'You could not be signed in. Check your connection and try again.',
      );
    }
  }

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <title>Organizer sign-in</title>
      <header className="bg-scarlet px-6 py-8 text-on-scarlet sm:px-12 lg:p-12 xl:p-16">
        <h1 className="text-head lg:text-poster">Organizer sign-in</h1>
      </header>
      <main className="px-6 py-8 sm:px-12 lg:p-12 xl:p-16">
        <form
          className="grid max-w-sm gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void signIn();
          }}
        >
          {problem && <Banner status="error" role="alert" title={problem} />}
          <TextInput
            type="email"
            label="Email"
            autoComplete="username"
            htmlName="email"
            isRequired
            value={email}
            onChange={setEmail}
            width="100%"
          />
          <TextInput
            type="password"
            label="Password"
            autoComplete="current-password"
            htmlName="password"
            isRequired
            value={password}
            onChange={setPassword}
            width="100%"
          />
          <div>
            <Button type="submit" variant="primary" size="lg" label="Sign in" isLoading={busy} />
          </div>
          <p className="text-note text-gray">
            Accounts and new passwords are set in Supabase by whoever runs this site. Speakers do
            not sign in. They use the link in their invitation.
          </p>
        </form>
      </main>
    </div>
  );
}
