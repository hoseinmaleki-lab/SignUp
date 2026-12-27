// Points the website at local Supabase by writing the git-ignored .env.local.
// Only the public URL and the publishable key are copied.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const output = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
});
const status = JSON.parse(output.slice(output.indexOf('{'))) as Record<string, string>;
writeFileSync(
  '.env.local',
  `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_ANON_KEY=${status.ANON_KEY}\n`,
);
console.log('Wrote .env.local for local Supabase.');
