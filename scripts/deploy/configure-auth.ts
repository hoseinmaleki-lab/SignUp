// Applies the sign-in settings of the hosted project: organizers use an email and a password,
// and accounts are made only in the Supabase dashboard. The local ones are in config.jsonc.
import { DeployError, hostedProject, manage, runStep, SITE_URL } from './hosted.ts';

type AuthConfig = Record<string, unknown>;

const SETTINGS: AuthConfig = {
  site_url: SITE_URL,
  uri_allow_list: '',
  disable_signup: true,
  external_email_enabled: true,
  mailer_autoconfirm: false,
};

/** Every other way to sign in is off, including any that Supabase adds later. */
function wanted(current: AuthConfig): AuthConfig {
  const others = Object.keys(current).filter(
    (name) => /^external_\w+_enabled$/.test(name) || name === 'passkey_enabled',
  );
  return { ...Object.fromEntries(others.map((name) => [name, false])), ...SETTINGS };
}

function differences(current: AuthConfig): AuthConfig {
  return Object.fromEntries(
    Object.entries(wanted(current)).filter(
      ([name, value]) => (current[name] || '') !== (value || ''),
    ),
  );
}

await runStep(async () => {
  const project = hostedProject();
  const read = () => manage<AuthConfig>(project, 'GET', '/config/auth');

  const changes = differences(await read());
  if (Object.keys(changes).length === 0) {
    console.log('The sign-in settings are already right.');
    return;
  }
  await manage(project, 'PATCH', '/config/auth', changes);
  const left = Object.keys(differences(await read()));
  if (left.length > 0) {
    throw new DeployError(`Supabase did not apply these sign-in settings: ${left.join(', ')}.`);
  }
  console.log(`Changed these sign-in settings: ${Object.keys(changes).join(', ')}.`);
});
