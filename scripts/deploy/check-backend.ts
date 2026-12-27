// Checks the hosted backend after it is deployed and before the website is published.
// Needs SUPABASE_PROJECT_ID, SUPABASE_ACCESS_TOKEN and SUPABASE_PUBLISHABLE_KEY.
import { checkBackend } from './backend-checks.ts';
import { DeployError, env, hostedProject, hostedSql, runStep } from './hosted.ts';

await runStep(async () => {
  const project = hostedProject();
  const results = await checkBackend({
    url: process.env.SUPABASE_URL ?? `https://${project.ref}.supabase.co`,
    publishableKey: env('SUPABASE_PUBLISHABLE_KEY'),
    sql: hostedSql(project, 'read'),
    ownAddress,
  });
  for (const { name, problems } of results) {
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'}  ${name}`);
    for (const problem of problems) console.log(`        ${problem}`);
  }
  const failed = results.filter(({ problems }) => problems.length > 0).length;
  if (failed > 0) {
    throw new DeployError(`${failed} backend checks failed, so the website was not published.`);
  }
});

/** Cloudflare, which is in front of every Supabase address, reports who is calling it. */
async function ownAddress(): Promise<string> {
  const url = process.env.OWN_ADDRESS_URL ?? 'https://api.supabase.com/cdn-cgi/trace';
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const address = /^ip=(.+)$/m.exec(await response.text())?.[1];
  if (!response.ok || !address) throw new DeployError('Could not look up this runner’s address.');
  return address;
}
