// Creates an organizer on local Supabase and prints the password once. On the hosted
// project a person does this in the Supabase dashboard instead (see README.md).
import { randomBytes } from 'node:crypto';
import { connectLocalDatabase } from './lib/local-database.ts';
import { createLocalUser } from './lib/local-stack.ts';

const email = process.argv[2] ?? `organizer-${randomBytes(3).toString('hex')}@example.edu`;
const password = randomBytes(12).toString('base64url');

const db = connectLocalDatabase();
try {
  const userId = await createLocalUser(email, password);
  await db.query('insert into public.admins (user_id, email) values ($1, $2)', [userId, email]);
  console.log(`Sign in at http://localhost:5173/SignUp/#/admin\n${email}\n${password}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.end();
}
