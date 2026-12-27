import { createServer, request as forward, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { checkBackend } from '../../scripts/deploy/backend-checks.ts';
import type { Sql } from '../../scripts/deploy/hosted.ts';
import { closeDb, db, localStack, resetRateLimits } from '../support.ts';

const OWN_ADDRESS = '198.51.100.7';

const sql: Sql = async <Row>(query: string) => (await db().query(query)).rows as Row[];

let edge: Server;
let edgeUrl: string;

/** Stands in for the network in front of a hosted project, which sets the address header. */
beforeAll(async () => {
  const backend = new URL(localStack().apiUrl);
  edge = createServer((incoming, outgoing) => {
    const headers = { ...incoming.headers, 'cf-connecting-ip': OWN_ADDRESS };
    const { method, url: path } = incoming;
    const { hostname, port } = backend;
    incoming.pipe(
      forward({ hostname, port, method, path, headers }, (response) => {
        outgoing.writeHead(response.statusCode!, response.headers);
        response.pipe(outgoing);
      }),
    );
  });
  await new Promise<void>((resolve) => edge.listen(0, '127.0.0.1', resolve));
  edgeUrl = `http://127.0.0.1:${(edge.address() as AddressInfo).port}`;
});

beforeEach(resetRateLimits);
afterAll(async () => {
  edge.close();
  await closeDb();
});

async function problems(url: string, publishableKey = localStack().publishableKey) {
  const results = await checkBackend({
    url,
    publishableKey,
    sql,
    ownAddress: () => Promise.resolve(OWN_ADDRESS),
  });
  return results.flatMap((result) => result.problems);
}

it('passes a correct backend and leaves no records behind', async () => {
  const count = async () =>
    (
      await db().query(`select (select count(*) from public.invitees) as invitees,
        (select count(*) from public.invitations) as invitations,
        (select count(*) from public.bookings) as bookings,
        (select count(*) from public.audit_log) as audit, (select count(*) from auth.users) as users`)
    ).rows;
  const before = await count();
  expect(await problems(edgeUrl)).toEqual([]);
  expect(await count()).toEqual(before);
});

it('notices when callers can choose the address they are counted under', async () => {
  // Local Supabase has nothing in front of it, so it believes the header.
  const found = await problems(localStack().apiUrl);
  expect(found).toContain('a caller can choose their address with cf-connecting-ip');
  expect(found).toContain('the caller’s real address was not counted');
});

it('notices tables and functions that browsers can reach', async () => {
  await db().query(`
    create table public.check_leak (id int);
    grant select on public.check_leak to anon;
    create function public.check_leak_fn() returns int language sql return 1;
    grant execute on function public.check_leak_fn() to authenticated;
    notify pgrst, 'reload schema'`);
  try {
    const found = await problems(edgeUrl);
    expect(found).toContain('anon may use check_leak');
    expect(found).toContain('authenticated may use check_leak_fn()');
    expect(found).toContain('check_leak has no row level security');
  } finally {
    await db().query(`drop table public.check_leak; drop function public.check_leak_fn();
      notify pgrst, 'reload schema'`);
  }
});
