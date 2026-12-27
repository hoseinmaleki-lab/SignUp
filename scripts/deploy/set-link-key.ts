// Gives the hosted Edge Functions the key that seals invitation links. Supabase keeps the
// first one: another key could not open the copies already stored, so it is refused.
import { createHash } from 'node:crypto';
import { DeployError, env, hostedProject, manage, runStep } from './hosted.ts';

const NAME = 'INVITATION_TOKEN_KEY';

await runStep(async () => {
  const project = hostedProject();
  const key = env(NAME);
  // Supabase lists the SHA-256 of each secret and never the secret itself.
  const secrets = await manage<{ name: string; value: string }[]>(project, 'GET', '/secrets');
  const current = secrets.find(({ name }) => name === NAME);
  if (!current) {
    await manage(project, 'POST', '/secrets', [{ name: NAME, value: key }]);
    console.log('Stored the link key in Supabase.');
    return;
  }
  if (current.value !== createHash('sha256').update(key).digest('hex')) {
    throw new DeployError(
      `${NAME} in GitHub is not the key that Supabase already has. Put the saved copy of the ` +
        'original key back in the GitHub secret. Nothing was changed in Supabase.',
    );
  }
  console.log('Supabase already has this link key.');
});
