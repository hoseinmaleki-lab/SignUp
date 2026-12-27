// Makes the first account an organizer, so nobody has to edit the database by hand. It acts
// only while there is no organizer and exactly one confirmed account. Later organizers are
// added in the dashboard, under Settings. Prints no email address.
import { DeployError, hostedProject, hostedSql, runStep } from './hosted.ts';

await runStep(async () => {
  const [result] = await hostedSql(
    hostedProject(),
    'write',
  )<{ organizers: number; accounts: number; added: number }>(`
    with accounts as (
      select id, email from auth.users
      where email is not null and email_confirmed_at is not null and deleted_at is null
    ), added as (
      insert into public.admins (user_id, email)
      select id, email from accounts
      where not exists (select from public.admins) and (select count(*) from accounts) = 1
      returning 1
    )
    select
      (select count(*)::int from public.admins) as organizers,
      (select count(*)::int from accounts) as accounts,
      (select count(*)::int from added) as added`);

  if (result.organizers > 0) {
    console.log('There is already an organizer.');
  } else if (result.added === 1) {
    console.log('Made the first account an organizer.');
  } else if (result.accounts === 0) {
    console.log(
      '::warning::Nobody can open the organizer dashboard yet. Create an account in Supabase ' +
        'under Authentication > Users, then run this workflow again.',
    );
  } else {
    throw new DeployError(
      `There are ${result.accounts} accounts and no organizer, so it is unclear whose dashboard ` +
        'this is. Delete the extra accounts in Supabase under Authentication > Users.',
    );
  }
});
