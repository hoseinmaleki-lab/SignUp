// Points the website at local Supabase by writing the git-ignored .env.local.
// Only the public URL and the publishable key are copied.
import { writeFileSync } from 'node:fs';
import { localStack } from './lib/local-stack.ts';

const { apiUrl, publishableKey } = localStack();
writeFileSync(
  '.env.local',
  `VITE_SUPABASE_URL=${apiUrl}\nVITE_SUPABASE_ANON_KEY=${publishableKey}\n`,
);
console.log('Wrote .env.local for local Supabase.');
