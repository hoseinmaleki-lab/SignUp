import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  ALL_FILLED,
  archiveSeries,
  call,
  closeDb,
  confirmBooking,
  createSeries,
  expireInvitation,
  mint,
  passDeadline,
  putOnHold,
  resetRateLimits,
  revokeInvitation,
} from '../support.ts';

const NAME = 'Dev Speaker';
const FEB_26 = '2027-02-26';

const open = (page: Page, token: string) => page.goto(`#/i/${token}`);
const date = (page: Page, name: string) => page.getByRole('radio', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** The layout holds at this size, and an automated accessibility check finds nothing. */
async function expectSound(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].target}`)).toEqual([]);
}

test.beforeEach(resetRateLimits);
test.afterAll(closeDb);

test('reserves a date when all five series fields are empty', async ({ page }) => {
  const series = await createSeries();
  const other = await mint(series.id, { name: 'Someone Else' });
  await call('book', { token: other.token, slot_id: series.slots[FEB_26] });
  const { token } = await mint(series.id, { name: NAME });

  await open(page, token);
  await expect(heading(page, 'Choose your date')).toBeVisible();
  await expect(page.getByText(`Hello, ${NAME}.`)).toBeVisible();
  for (const label of ['Location', 'Contact', 'Reserve by']) {
    await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(date(page, 'Friday, February 26')).toBeDisabled();
  await expect(page.getByText('Someone Else')).toHaveCount(0);
  await expectSound(page);

  await button(page, 'Reserve a date').click();
  await expect(page.getByText('Choose one of the available dates first.').first()).toBeVisible();

  await date(page, 'Friday, March 5').check();
  await button(page, 'Reserve Friday, March 5').click();
  await expect(heading(page, 'Reservation received')).toBeVisible();
  await expect(page.getByText('Pending organizer confirmation')).toBeVisible();
  await expect(page.getByText('Friday, March 5, 2027')).toBeVisible();
  await expectSound(page);

  await page.reload();
  await expect(heading(page, 'Reservation received')).toBeVisible();
  await expect(page.getByText('Friday, March 5, 2027')).toBeVisible();
});

test('shows all five series fields when they are filled', async ({ page }) => {
  const series = await createSeries(ALL_FILLED);
  const { token } = await mint(series.id, { name: NAME });
  await open(page, token);

  await expect(heading(page, ALL_FILLED.title!)).toBeVisible();
  await expect(page.getByText('Choose your date')).toHaveCount(0);
  await expect(page.getByText(`Hello, ${NAME}.`)).toBeVisible();
  await expect(page.getByText(ALL_FILLED.welcome!)).toBeVisible();
  await expect(page.getByText(ALL_FILLED.location!)).toBeVisible();
  await expect(page.getByRole('link', { name: ALL_FILLED.contact! })).toBeVisible();
  await expect(page.getByText('January 15, 2035 at 5:00 PM EST')).toBeVisible();
  await expectSound(page);

  await date(page, 'Friday, February 19').check();
  await button(page, 'Reserve Friday, February 19').click();
  await expect(heading(page, 'Reservation received')).toBeVisible();
});

test('explains a lost race and offers what is still open', async ({ page }) => {
  const series = await createSeries();
  const [slow, fast] = [await mint(series.id), await mint(series.id)];
  await open(page, slow.token);
  await date(page, 'Friday, February 26').check();
  await call('book', { token: fast.token, slot_id: series.slots[FEB_26] });

  await button(page, 'Reserve Friday, February 26').click();
  await expect(page.getByText('Friday, February 26 was just taken')).toBeVisible();
  await expect(date(page, 'Friday, February 26')).toBeDisabled();
  await expect(heading(page, 'Reservation received')).toHaveCount(0);
  await expectSound(page);

  await date(page, 'Friday, March 5').check();
  await button(page, 'Reserve Friday, March 5').click();
  await expect(heading(page, 'Reservation received')).toBeVisible();
  await expect(page.getByText('was just taken')).toHaveCount(0);
});

test('switches, declines, and chooses again with the same link', async ({ page }) => {
  const series = await createSeries();
  const { token } = await mint(series.id);
  await call('book', { token, slot_id: series.slots[FEB_26] });

  await open(page, token);
  await date(page, 'Friday, March 5').check();
  await button(page, 'Switch to Friday, March 5').click();
  await expect(page.getByText('Friday, March 5, 2027')).toBeVisible();
  await expect(date(page, 'Friday, February 26')).toBeEnabled();

  await button(page, 'I can no longer come').click();
  await page.getByRole('textbox').fill('A teaching clash');
  await expectSound(page);
  await button(page, 'Decline').click();
  await expect(heading(page, 'You declined the invitation')).toBeVisible();

  await page.reload();
  await expect(heading(page, 'You declined the invitation')).toBeVisible();
  await date(page, 'Friday, February 19').check();
  await button(page, 'Reserve Friday, February 19').click();
  await expect(heading(page, 'Reservation received')).toBeVisible();
});

test('asks the organizer to change a confirmed visit', async ({ page }) => {
  const series = await createSeries();
  const { token, inviteeId } = await mint(series.id);
  await call('book', { token, slot_id: series.slots[FEB_26] });
  await confirmBooking(inviteeId);

  await open(page, token);
  await expect(heading(page, 'Visit confirmed')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expectSound(page);

  await button(page, 'Ask for another date').click();
  await date(page, 'Friday, March 5').check();
  await button(page, 'Send the request').click();
  await expect(page.getByText('You asked to move to Friday, March 5.')).toBeVisible();
  await expect(page.getByText('Friday, February 26, 2027')).toBeVisible();
  await expect(button(page, 'Ask for another date')).toHaveCount(0);
});

for (const [when, close] of [
  ['the deadline passes', passDeadline],
  ['the series is archived', archiveSeries],
] as const) {
  test(`is view only after ${when}`, async ({ page }) => {
    const series = await createSeries();
    const [booked, waiting] = [await mint(series.id), await mint(series.id)];
    await call('book', { token: booked.token, slot_id: series.slots[FEB_26] });
    await close(series.id);

    await open(page, booked.token);
    await expect(heading(page, 'Reservation received')).toBeVisible();
    await expect(page.getByText('Booking is closed, so')).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(0);

    await open(page, waiting.token);
    await expect(heading(page, 'Booking is closed')).toBeVisible();
    await expect(page.getByText('Friday, March 5')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expectSound(page);
  });
}

test('is view only while the speaker is on hold', async ({ page }) => {
  const series = await createSeries();
  const { token, inviteeId } = await mint(series.id);
  await putOnHold(inviteeId);
  await open(page, token);
  await expect(heading(page, 'Booking is closed')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('turns away links that are expired, revoked or incomplete', async ({ page }) => {
  const series = await createSeries();
  const [expired, revoked] = [await mint(series.id), await mint(series.id)];
  await expireInvitation(expired.invitationId);
  await revokeInvitation(revoked.invitationId);

  for (const token of [expired.token, revoked.token, expired.token.slice(0, 20)]) {
    await open(page, token);
    await expect(heading(page, 'This link does not work')).toBeVisible();
  }
  await expectSound(page);

  await page.goto('');
  await expect(heading(page, 'Open your personal link')).toBeVisible();
  await expectSound(page);
});

test('keeps the token and private details off the wire', async ({ page }) => {
  const series = await createSeries();
  const { token } = await mint(series.id, {
    name: NAME,
    institution: 'Private University',
    email: 'private@example.edu',
  });
  const urls: string[] = [];
  const bodies: Promise<string>[] = [];
  const sent: unknown[] = [];
  page.on('request', (request) => {
    urls.push(request.url(), request.headers().referer ?? '');
    if (request.url().endsWith('/book')) sent.push(request.postDataJSON());
  });
  page.on('response', (response) => {
    if (response.url().includes('/functions/') && response.status() === 200) {
      if (response.request().method() === 'POST') bodies.push(response.text());
    }
  });

  await open(page, token);
  await date(page, 'Friday, March 5').check();
  await button(page, 'Reserve Friday, March 5').click();
  await expect(heading(page, 'Reservation received')).toBeVisible();

  expect(urls.filter((url) => url.replace(/#.*/, '').includes(token))).toEqual([]);
  expect(sent).toEqual([{ token, slot_id: series.slots['2027-03-05'] }]);
  const received = (await Promise.all(bodies)).join('\n');
  expect(received).toContain(NAME);
  expect(received).not.toMatch(/private/i);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
