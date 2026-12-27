// Looks up the publishable key, which the website needs and which is meant to be public.
import { DeployError, hostedProject, manage, runStep, setOutput } from './hosted.ts';

await runStep(async () => {
  const keys = await manage<{ name: string; type?: string | null; api_key?: string | null }[]>(
    hostedProject(),
    'GET',
    '/api-keys',
  );
  const key = keys.find(({ name, type }) => type === 'publishable' && name === 'default')?.api_key;
  if (!key || !/^sb_publishable_[\w-]+$/.test(key)) {
    throw new DeployError(
      'The project has no publishable key named "default". Create one in Supabase under ' +
        'Project Settings > API Keys.',
    );
  }
  setOutput('publishable_key', key);
  console.log('Found the publishable key.');
});
