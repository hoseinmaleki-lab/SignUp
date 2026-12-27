// Gives the local Edge Functions a key for sealing invitation links, once. The file is
// git-ignored, and Supabase reads it when it starts. The hosted project gets its own key.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'supabase/functions/.env';

const current = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
if (!/^INVITATION_TOKEN_KEY=/m.test(current)) {
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  const line = `INVITATION_TOKEN_KEY=${randomBytes(32).toString('base64')}\n`;
  writeFileSync(FILE, current + separator + line, { mode: 0o600 });
  console.log(`Added a new link key to ${FILE}.`);
}
