import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** The layout holds at this size, and an automated accessibility check finds nothing. */
export async function expectSound(page: Page) {
  // Text that is still fading in would fail the contrast check.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(({ effect }) => effect?.getTiming().iterations !== Infinity)
        .map(({ finished }) => finished.catch(() => undefined)),
    ),
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map(
      ({ id, nodes }) => `${id}: ${nodes[0].target} ${nodes[0].any[0]?.message ?? ''}`,
    ),
  ).toEqual([]);
}
