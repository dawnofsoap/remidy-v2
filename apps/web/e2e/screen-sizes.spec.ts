import { expect, test, type Page } from '@playwright/test';
import { mockSignedIn, saveScreenshot } from './support.ts';

// Pages use the whole screen, from a small laptop to 4K, with the server mocked.
const iso = (offsetDays: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
// A busy day in the middle of this month's grid.
const busyDay = iso(0);
const skipOnPhone = () => {
  test.skip(test.info().project.name === 'phone', 'About screens wider than a phone.');
};
const NAMES = ['Rent', 'Water', 'Electric', 'Internet', 'Phone', 'Car loan', 'Gym', 'Trash'];

const entry = (index: number) => ({
  id: `e${String(index)}`,
  billId: `b${String(index)}`,
  spaceId: 'sp1',
  shared: false,
  name: NAMES[index] ?? 'Bill',
  dueOn: busyDay,
  expectedCents: 1000,
  isVariable: false,
  categoryName: 'Utilities',
  logoId: null,
  autopay: false,
  state: 'open',
  paidCents: 0,
});

const bill = (index: number) => ({
  id: `b${String(index)}`,
  spaceId: 'sp1',
  shared: false,
  name: NAMES[index] ?? 'Bill',
  merchant: null,
  expectedCents: 1000,
  isVariable: false,
  schedule: { kind: 'repeat', unit: 'month', every: 1, firstDue: busyDay, lastDue: null },
  categoryId: null,
  categoryName: 'Utilities',
  autopay: false,
  url: null,
  notes: null,
  logoId: null,
  defaultAccountId: null,
  archived: false,
});

async function withBills(page: Page) {
  await mockSignedIn(page);
  await page.route('**/api/v1/features', (route) =>
    route.fulfill({ json: { enabled: ['bills'] } }),
  );
  await page.route('**/api/v1/agenda?**', (route) =>
    route.fulfill({ json: { overdue: [], upcoming: NAMES.map((_, index) => entry(index)) } }),
  );
  await page.route('**/api/v1/bills', (route) =>
    route.fulfill({ json: NAMES.map((_, index) => bill(index)) }),
  );
  await page.route('**/api/v1/totals?**', (route) =>
    route.fulfill({ json: { dueCents: 0, unknownCount: 0, paidCents: 0 } }),
  );
}

test('Bills uses the whole width of a wide screen', async ({ page }) => {
  skipOnPhone();
  await page.setViewportSize({ width: 2560, height: 1440 });
  await withBills(page);
  await page.goto('/bills');
  const table = await page.getByRole('table', { name: 'Bills' }).boundingBox();
  const main = await page.getByRole('main').boundingBox();
  // Only the page's own padding is left beside the table.
  expect((main?.width ?? 0) - (table?.width ?? 0)).toBeLessThan(100);
  await saveScreenshot(page, 'bills-2560');
});

test('the calendar fills the window, and a taller one shows more bills on a day', async ({
  page,
}) => {
  skipOnPhone();
  await withBills(page);
  // With names, so each bill takes a line of the day's height.
  await page.addInitScript(() => {
    localStorage.setItem('remidy.calendar.names', 'true');
  });
  const busy = () =>
    page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /8 due$/ }) });
  // The "+N more" line, read once the days have their size.
  const hiddenAt = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.goto('/calendar');
    const more = busy().getByRole('button', { name: /more/ });
    await expect(more).toBeVisible();
    await page.waitForTimeout(300);
    return Number(/\+(\d+)/.exec((await more.textContent()) ?? '')?.[1]);
  };

  const hiddenSmall = await hiddenAt(1366, 768);
  const hiddenTall = await hiddenAt(2560, 1440);
  expect(hiddenTall).toBeLessThan(hiddenSmall);
  // It fills the window, with the month's totals above it, and stops at the bottom.
  const bottom = async () => {
    const grid = await page.getByRole('list', { name: /\d{4}$/ }).boundingBox();
    return (grid?.y ?? 0) + (grid?.height ?? 0);
  };
  // How far the page scrolls down, which should be not at all.
  const overflow = () =>
    page.evaluate(() => {
      const scroller = document.scrollingElement ?? document.documentElement;
      const main = document.querySelector('main');
      return Math.max(
        scroller.scrollHeight - scroller.clientHeight,
        main ? main.scrollHeight - main.clientHeight : 0,
      );
    });
  expect(await bottom()).toBeGreaterThan(1440 - 100);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await saveScreenshot(page, 'calendar-2560');
  // A full-HD screen, and one with less height once the browser's own bars are taken off.
  for (const height of [1080, 930]) {
    await hiddenAt(1920, height);
    expect(await overflow(), `at 1920×${String(height)}`).toBeLessThanOrEqual(0);
  }
});

test('Home’s cards fill each screen, with no sideways scrolling', async ({ page }) => {
  skipOnPhone();
  await withBills(page);
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const figures = await page.getByRole('region', { name: 'This month' }).boundingBox();
    const main = await page.getByRole('main').boundingBox();
    // Only the page's own padding is left beside the cards.
    expect((main?.width ?? 0) - (figures?.width ?? 0)).toBeLessThan(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    // The month's bills are as tall as they need to be: the card ends just after its last bill.
    const monthCard = page.getByRole('region', { name: / bills$/ });
    const month = await monthCard.boundingBox();
    const last = await monthCard.getByRole('listitem').last().boundingBox();
    expect((month?.y ?? 0) + (month?.height ?? 0)).toBeLessThan(
      (last?.y ?? 0) + (last?.height ?? 0) + 10,
    );
    await saveScreenshot(page, `home-${String(width)}`);
  }
});
