// Prints a throwaway invitation for the seeded series on local Supabase.
// Do not redirect the output into a file that git tracks.
import { connectLocalDatabase, mintInvitation } from './lib/local-database.ts';

const db = connectLocalDatabase();
try {
  const { rows } = await db.query<{ id: string }>(
    'select id from public.series where archived_at is null order by created_at limit 1',
  );
  if (rows.length === 0) throw new Error('No series found. Run "npm run db:reset" first.');
  const { rowCount: taken } = await db.query(
    `select 1 from public.invitees where series_id = $1 and lower(email) = 'dev@localhost'`,
    [rows[0].id],
  );
  const { token } = await mintInvitation(db, {
    seriesId: rows[0].id,
    email: taken ? undefined : 'dev@localhost',
  });
  console.log(token);
  console.log(`http://localhost:5173/SignUp/#/i/${token}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.end();
}
