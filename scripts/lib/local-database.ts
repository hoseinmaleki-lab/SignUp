import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

const LOCAL_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/** Connects to the local Supabase database, and refuses to touch any other one. */
export function connectLocalDatabase(): pg.Pool {
  const url = process.env.LOCAL_DB_URL ?? LOCAL_URL;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error('This tool only runs against a local Supabase database.');
  }
  return new pg.Pool({ connectionString: url, max: 20 });
}

export interface MintOptions {
  seriesId: string;
  name?: string;
  institution?: string;
  email?: string;
}

export interface MintedInvitation {
  /** Keep this in memory. It must never reach a file that git tracks. */
  token: string;
  inviteeId: string;
  invitationId: string;
}

/** Creates a throwaway invitee with a live invitation, and returns its raw token once. */
export async function mintInvitation(
  db: pg.Pool,
  { seriesId, name, institution, email }: MintOptions,
): Promise<MintedInvitation> {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await db.query<{ invitee_id: string; id: string }>(
    `with invitee as (
       insert into public.invitees (series_id, name, institution, email)
       values ($1, $2, $3, $4)
       returning id, series_id
     )
     insert into public.invitations (series_id, invitee_id, token_hash, status)
     select series_id, id, $5, 'invited' from invitee
     returning invitee_id, id`,
    [
      seriesId,
      name ?? 'Dev Speaker',
      institution ?? 'Example University',
      email ?? `dev+${randomBytes(6).toString('hex')}@localhost`,
      createHash('sha256').update(token, 'utf8').digest(),
    ],
  );
  return { token, inviteeId: rows[0].invitee_id, invitationId: rows[0].id };
}
