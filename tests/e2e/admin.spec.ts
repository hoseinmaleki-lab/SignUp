import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import {
  addInvitee,
  admin,
  ALL_FILLED,
  call,
  closeDb,
  createAccount,
  createOrganizer,
  createSeries,
  issueLink,
  resetRateLimits,
  type TestAccount,
} from '../support.ts';
import { workbook } from '../workbook.ts';
import { expectSound } from './helpers.ts';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const section = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
const row = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text });
const figure = (page: Page, label: string) =>
  page.getByRole('term').filter({ hasText: label }).locator('xpath=following-sibling::dd');

async function choose(page: Page, more: string, item: string) {
  await button(page, `More for ${more}`).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

async function pick(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

async function signIn(page: Page, { email, password }: TestAccount) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await button(page, 'Sign in').click();
}

async function openDashboard(page: Page, account: TestAccount, seriesId: string, name = '') {
  await page.goto(`#/admin/${name}?series=${seriesId}`);
  await signIn(page, account);
  await expect(button(page, 'Sign out')).toBeVisible();
}

test.beforeEach(resetRateLimits);
test.afterAll(closeDb);

test('runs a whole invitation: import, link, booking, confirmation, export', async ({
  page,
  context,
}) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openDashboard(page, organizer, series.id);
  await expect(page.getByText('Nobody is on the list yet.')).toBeVisible();
  await expectSound(page);

  await section(page, 'Invitees');
  await button(page, 'Import a list').click();
  const file = page.locator('input[type=file]');
  await file.setInputFiles({
    name: 'people.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Name,Institution,Email,Nomination rank\n' +
        'Avery Example,Northfield University,avery@example.edu,1\n' +
        ',Easton College,blake@example.edu,2\n' +
        'Casey Placeholder,Lakeview Institute,not-an-email,x\n' +
        'Drew Fictional,Harbor State University,AVERY@example.edu,4\n',
    ),
  });
  await expect(page.getByText('4 rows have a problem')).toBeVisible();
  await expect(page.getByRole('row').nth(1)).toContainText('Same email as row 5.');
  await expect(page.getByRole('row').nth(2)).toContainText('Name is missing.');
  await expect(page.getByRole('row').nth(3)).toContainText(
    'Email is not a valid address. Nomination rank is not a whole number.',
  );
  await expect(page.getByRole('button', { name: /^Import \d/ })).toHaveCount(0);
  await expectSound(page);

  await file.setInputFiles({
    name: 'people.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(
      workbook([
        ['Name', 'Institution', 'Email', 'Invitation priority'],
        ['Blake Sample', 'Easton College', 'blake@example.edu', 2],
        ['Avery Example', 'Northfield University', 'avery@example.edu', 1],
      ]),
    ),
  });
  await expect(page.getByText('2 people to add, 0 people to update.')).toBeVisible();
  await button(page, 'Import 2 people').click();
  await expect(page.getByText('Imported 2 people. Nobody has been sent anything.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([
    'Avery Example',
    'Blake Sample',
  ]);

  await button(page, 'Create link for Avery Example').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Dear Avery Example,')).toBeVisible();
  await expectSound(page);
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await button(page, 'Copy link').click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  const link = await copied();
  await button(page, 'Copy message').click();
  await expect(page.getByText('Message copied.')).toBeVisible();
  expect(await copied()).toContain(link);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  const speaker = await context.newPage();
  await speaker.goto(link);
  await speaker.getByRole('radio', { name: 'Friday, February 26' }).check();
  await button(speaker, 'Reserve Friday, February 26').click();
  await expect(heading(speaker, 'Reservation received')).toBeVisible();

  await page.reload();
  await section(page, 'Overview');
  await expect(row(page, 'Avery Example reserved Friday, February 26.')).toBeVisible();
  await button(page, 'Confirm Avery Example for Friday, February 26').click();
  await expect(page.getByText('The visit on Friday, February 26 is confirmed.')).toBeVisible();
  await expect(figure(page, 'Confirmed visits')).toHaveText('1');
  await speaker.reload();
  await expect(heading(speaker, 'Visit confirmed')).toBeVisible();

  // The same link again, long after it was made and used.
  await section(page, 'Invitees');
  await button(page, 'Link and email for Avery Example').click();
  await button(page, 'Copy link').click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  expect((await copied()) === link).toBe(true);
  await page.keyboard.press('Escape');

  await section(page, 'Schedule');
  const download = page.waitForEvent('download');
  await button(page, 'Export').click();
  const path = await (await download).path();
  const lines = (await readFile(path, 'utf8')).split('\r\n');
  expect(lines[0]).toBe(
    '\uFEFFdate,slot_status,booking_status,name,institution,email,recommending_faculty,nomination_rank,invitation_priority,invitation_status,reserved_at,confirmed_at',
  );
  expect(lines.some((line) => /^2027-02-26,open,confirmed,Avery Example,/.test(line))).toBe(true);
  expect(lines.some((line) => line.includes('Blake Sample'))).toBe(true);

  await section(page, 'Activity');
  await expect(page.getByText(`${organizer.email} opened the link of Avery Example`)).toHaveCount(
    2,
  );
  await expect(page.getByText(`${organizer.email} exported the schedule`)).toBeVisible();
  expect(await page.content()).not.toContain(link.split('/i/')[1]);
  await expectSound(page);
});

test('shows nothing to people who are not organizers', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  await addInvitee(organizer.jwt, series.id, { name: 'Hidden Example' });
  const account = await createAccount();
  await page.goto(`#/admin/invitees?series=${series.id}`);
  await expect(page.getByRole('heading', { name: 'Organizer sign-in' })).toBeVisible();
  await expect(page.getByText(/sign up|forgot/i)).toHaveCount(0);
  await expectSound(page);

  await signIn(page, { ...account, password: 'not the password' });
  await expect(page.getByText('do not match an account')).toBeVisible();
  await expect(button(page, 'Sign out')).toHaveCount(0);

  await signIn(page, account);
  await expect(heading(page, 'No access')).toBeVisible();
  await expect(page.getByText('Hidden Example')).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expectSound(page);

  await button(page, 'Sign out').click();
  await signIn(page, organizer);
  await expect(heading(page, 'Hidden Example')).toBeVisible();
});

test('keeps the session in this tab and ends it on sign-out', async ({ page, context }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  await openDashboard(page, organizer, series.id);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.reload();
  await expect(button(page, 'Sign out')).toBeVisible();
  const other = await context.newPage();
  await other.goto(`#/admin?series=${series.id}`);
  await expect(button(other, 'Sign in')).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(button(page, 'Sign in')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('sends a removed organizer away at their next action', async ({ page }) => {
  const organizer = await createOrganizer();
  const other = await createOrganizer();
  const series = await createSeries();
  await openDashboard(page, other, series.id, 'schedule');
  const { body } = await admin<{ organizers: { id: string; email: string }[] }>(
    organizer.jwt,
    'organizers',
  );
  const { id } = body.organizers.find(({ email }) => email === other.email)!;
  await admin(organizer.jwt, 'remove_organizer', { organizer_id: id });
  await choose(page, 'Friday, February 19', 'Block');
  await expect(heading(page, 'No access')).toBeVisible();
});

test('answers change and cancel requests from confirmed speakers', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  for (const [name, date] of [
    ['Avery Example', '2027-02-19'],
    ['Blake Sample', '2027-02-26'],
  ]) {
    const id = await addInvitee(organizer.jwt, series.id, { name });
    const token = await issueLink(organizer.jwt, id);
    await call('book', { token, slot_id: series.slots[date] });
    const { body } = await admin(organizer.jwt, 'dashboard', { series_id: series.id });
    const booking = body.slots.find((slot) => slot.date === date)!.booking!;
    await admin(organizer.jwt, 'confirm', { booking_id: booking.id });
    await call(
      'request-change',
      date === '2027-02-19'
        ? { token, type: 'change', preferred_slot_id: series.slots['2027-03-05'] }
        : { token, type: 'decline', message: 'I will be travelling.' },
    );
  }
  await openDashboard(page, organizer, series.id, 'overview');
  await expect(row(page, 'Avery Example asks to move')).toContainText('to Friday, March 5.');
  await expect(page.getByText('“I will be travelling.”')).toBeVisible();
  await expectSound(page);

  await button(page, 'Move to Friday, March 5').click();
  await expect(page.getByText('Avery Example now has Friday, March 5.')).toBeVisible();
  await button(page, 'Keep Friday, February 26').click();
  await expect(page.getByText('Blake Sample keeps Friday, February 26.')).toBeVisible();
  await expect(figure(page, 'Requests to answer')).toHaveText('0');
  await expect(figure(page, 'Reserved, not confirmed')).toHaveText('1');
  await expect(figure(page, 'Confirmed visits')).toHaveText('1');
});

test('manages dates, and explains when a date was taken meanwhile', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  const avery = await addInvitee(organizer.jwt, series.id, { name: 'Avery Example' });
  await addInvitee(organizer.jwt, series.id, { name: 'Blake Sample' });
  await openDashboard(page, organizer, series.id, 'schedule');
  await expectSound(page);

  await button(page, 'Reserve Friday, February 19 for someone').click();
  await pick(page, 'Speaker', 'Blake Sample');
  await expectSound(page);
  const token = await issueLink(organizer.jwt, avery);
  await call('book', { token, slot_id: series.slots['2027-02-19'] });
  await button(page, 'Reserve for Blake Sample').click();
  await expect(page.getByText('Someone else has that date now.')).toBeVisible();
  await expect(row(page, 'Avery Example')).toContainText('Reserved');

  await choose(page, 'Friday, February 19', 'Cancel the visit');
  await expect(page.getByRole('alertdialog')).toContainText("Cancel Avery Example's visit?");
  await expectSound(page);
  await button(page, 'Go back').last().click();
  await expect(row(page, 'Avery Example')).toContainText('Reserved');
  await choose(page, 'Friday, February 19', 'Cancel the visit');
  await button(page, 'Cancel the visit').click();
  await expect(page.getByText('Friday, February 19 is open again.')).toBeVisible();

  await choose(page, 'Friday, March 5', 'Block');
  await expect(page.getByText('Friday, March 5 is blocked.')).toBeVisible();
  await choose(page, 'Friday, February 26', 'Remove');
  await button(page, 'Remove the date').click();
  await expect(page.getByText('Friday, February 26 is removed.')).toBeVisible();
  await expect(heading(page, 'Friday, February 26')).toHaveCount(0);

  await button(page, 'Add a date').click();
  // Phones get their own date picker, whose field holds an ISO date.
  const field = page.getByLabel('Date', { exact: true });
  const isNative = (await field.getAttribute('type')) === 'date';
  await field.fill(isNative ? '2027-04-09' : 'April 9, 2027');
  if (!isNative) await field.press('Enter');
  await button(page, 'Add Friday, April 9').click();
  await expect(page.getByText('Friday, April 9 is on the schedule.')).toBeVisible();
});

test('replaces and revokes links, and removes a person for good', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  const id = await addInvitee(organizer.jwt, series.id, { name: 'Avery Example' });
  const first = await issueLink(organizer.jwt, id);
  await openDashboard(page, organizer, series.id, 'invitees');

  await choose(page, 'Avery Example', 'Replace the link');
  await button(page, 'Replace the link').click();
  await expect(page.getByRole('dialog').getByText('Dear Avery Example,')).toBeVisible();
  expect((await call('invite-session', { token: first })).status).toBe(401);
  await page.keyboard.press('Escape');

  await choose(page, 'Avery Example', 'Revoke the link');
  await button(page, 'Revoke the link').click();
  await expect(
    page.getByText('Avery Example’s link').or(page.getByText('No link yet')),
  ).toBeVisible();

  await choose(page, 'Avery Example', 'Edit details');
  await page.getByLabel('Name').fill('Avery Renamed');
  await page.getByLabel('Email').fill('nobody');
  await button(page, 'Save').click();
  await expect(page.getByText('Email is not a valid address').first()).toBeVisible();
  await expectSound(page);
  await page.getByLabel('Email').fill('renamed@example.edu');
  await button(page, 'Save').click();
  await expect(heading(page, 'Avery Renamed')).toBeVisible();

  await choose(page, 'Avery Renamed', 'Remove');
  await button(page, 'Delete their details').click();
  await expect(page.getByText('Nobody yet.')).toBeVisible();
  await section(page, 'Activity');
  await expect(page.getByText('removed someone and deleted their details')).toBeVisible();
  await expect(page.getByText(/Avery/)).toHaveCount(0);
});

test('saves, empties and archives a series, and starts another', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries(ALL_FILLED);
  await openDashboard(page, organizer, series.id, 'settings');
  await expect(heading(page, ALL_FILLED.title!)).toBeVisible();
  await expect(page.getByText(`${organizer.email} (you)`)).toBeVisible();
  await expectSound(page);

  for (const label of ['Title', 'Welcome text', 'Location', 'Contact']) {
    await page.getByRole('textbox', { name: label }).fill('');
  }
  await button(page, 'Save').click();
  await expect(page.getByText('The settings are saved.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('2027');

  await page.getByLabel('Email of their account').fill('nobody@example.org');
  await button(page, 'Add organizer').click();
  await expect(page.getByText('There is no confirmed account with that email.')).toBeVisible();

  await button(page, 'Archive this series').click();
  await button(page, 'Archive the series').click();
  await expect(page.getByText('Archived. Speakers can look but not change dates.')).toBeVisible();
  await section(page, 'Activity');
  await button(page, 'Delete').click();
  await button(page, 'Delete the activity').click();
  await expect(page.getByText('deleted the earlier activity')).toBeVisible();

  await section(page, 'Settings');
  await button(page, 'Create another series').click();
  await button(page, 'Create the series').click();
  await expect(heading(page, 'New series')).toBeVisible();
  await section(page, 'Schedule');
  await expect(page.getByText('No dates yet.')).toBeVisible();
  await expectSound(page);
});

test('offers a way on when the dashboard cannot load', async ({ page }) => {
  const organizer = await createOrganizer();
  const series = await createSeries();
  await page.goto(`#/admin?series=${series.id}`);
  await page.route('**/functions/v1/admin', (route) => route.abort());
  await signIn(page, organizer);
  await expect(heading(page, 'The dashboard did not load')).toBeVisible();
  await expectSound(page);
  await page.unroute('**/functions/v1/admin');
  await button(page, 'Try again').click();
  await expect(heading(page, 'Waiting for you')).toBeVisible();

  await page.goto(`#/admin?series=${crypto.randomUUID()}`);
  await expect(page.getByText('There is no series at this address.')).toBeVisible();
});

test('never sends the dashboard code to speakers', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  await page.goto(`#/i/${'a'.repeat(43)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(scripts.filter((url) => /AdminPage/.test(url))).toEqual([]);
  await page.goto('#/admin');
  await expect(button(page, 'Sign in')).toBeVisible();
  expect(scripts.some((url) => /AdminPage/.test(url))).toBe(true);
});
