// Decides whether the deployment can run. Missing settings are normal before the hosted
// project exists, so they skip the deployment. Settings that are present but wrong fail it.
import { appendFileSync } from 'node:fs';
import { DeployError, env, runStep, setOutput } from './hosted.ts';
import { linkKeyProblem } from './link-key.ts';

const SECRETS: Record<string, (value: string) => string | null> = {
  SUPABASE_PROJECT_ID: (value) =>
    /^[a-z]{20}$/.test(value)
      ? null
      : 'must be the 20 lowercase letters after /project/ in the Supabase dashboard address, and nothing else.',
  SUPABASE_ACCESS_TOKEN: (value) =>
    /^sbp_\w+$/.test(value) ? null : 'must start with sbp_ and have no spaces or line breaks.',
  INVITATION_TOKEN_KEY: linkKeyProblem,
};

await runStep(async () => {
  const missing: string[] = [];
  const wrong: string[] = [];
  for (const [name, problemWith] of Object.entries(SECRETS)) {
    const value = process.env[name];
    const problem = value ? problemWith(value) : null;
    if (!value) missing.push(`The repository secret ${name} is not set.`);
    if (problem) wrong.push(`The repository secret ${name} ${problem}`);
  }
  if (!(await pagesBuildsFromActions())) {
    missing.push('GitHub Pages is not on: under Settings > Pages, set Source to GitHub Actions.');
  }

  if (wrong.length > 0) throw new DeployError(wrong.join('\n'));
  setOutput('ready', String(missing.length === 0));
  if (missing.length === 0) {
    console.log('Every setting is in place.');
    return;
  }
  console.log(`::warning::Nothing was deployed. ${missing.join(' ')}`);
  appendFileSync(
    env('GITHUB_STEP_SUMMARY'),
    [
      '## Nothing was deployed',
      '',
      'The tests ran, but the deployment was skipped because these settings are missing:',
      '',
      ...missing.map((line) => `- ${line}`),
      '',
      'Once they are in place, open Actions > Deploy and choose Run workflow.',
      '',
    ].join('\n'),
  );
});

async function pagesBuildsFromActions(): Promise<boolean> {
  const api = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const response = await fetch(`${api}/repos/${env('GITHUB_REPOSITORY')}/pages`, {
    headers: { Authorization: `Bearer ${env('GITHUB_TOKEN')}` },
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new DeployError(`GitHub answered ${response.status} about Pages.`);
  const { build_type } = (await response.json()) as { build_type?: string };
  return build_type === 'workflow';
}
