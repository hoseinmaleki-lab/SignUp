// Checks the published website: the new version is being served, under /SignUp/, and it holds
// only public settings. Needs PAGE_URL, ENTRY_SCRIPT, SUPABASE_PROJECT_ID and
// SUPABASE_PUBLISHABLE_KEY. PAGE_URL comes from GitHub, ENTRY_SCRIPT from the build.
import { setTimeout as sleep } from 'node:timers/promises';
import { DeployError, env, runStep, SITE_URL } from './hosted.ts';

const ATTEMPTS = 20;

await runStep(async () => {
  const page = env('PAGE_URL');
  if (page !== SITE_URL) {
    throw new DeployError(`GitHub published to ${page}, but the app expects ${SITE_URL}.`);
  }
  const base = process.env.LOCAL_SITE_URL ?? SITE_URL;
  const script = env('ENTRY_SCRIPT');

  for (let attempt = 1; !(await read(base)).includes(script); attempt++) {
    if (attempt === ATTEMPTS) {
      throw new DeployError('The website does not show the new version yet. Run this job again.');
    }
    await sleep(15_000);
  }
  const code = await read(new URL(script, base).href);
  const problems = [
    code.includes(`https://${env('SUPABASE_PROJECT_ID')}.supabase.co`)
      ? null
      : 'it does not point at the hosted project',
    code.includes(env('SUPABASE_PUBLISHABLE_KEY')) ? null : 'it lacks the publishable key',
    /sb_secret_\w{8}|sbp_\w{8}/.test(code) ? 'it contains a private key' : null,
  ].filter((problem) => problem !== null);
  if (problems.length > 0) throw new DeployError(`The website is wrong: ${problems.join('; ')}.`);
  console.log(`${SITE_URL} is live and uses the hosted backend.`);
});

async function read(url: string): Promise<string> {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  return response.ok ? await response.text() : '';
}
