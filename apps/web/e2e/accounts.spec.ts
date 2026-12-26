import { expect, test, type Page } from '@playwright/test';
import { bill, iso, withBills } from './bills-mocks.ts';
import { expectNoViolations, mockSignedIn, saveScreenshot } from './support.ts';

// Payment accounts with the server mocked. The routes themselves are covered in accounts.test.ts
// and bill-accounts.test.ts.

const visa = {
  id: 'a1',
  spaceId: 'sp1',
  name: 'Visa',
  kind: 'credit_card',
  institution: 'Chase',
  lastFour: '4242',
  archived: false,
};
const checking = { ...visa, id: 'a2', name: 'Checking', kind: 'checking', lastFour: null };

async function withAccounts(page: Page, accounts: object[]) {
  await page.route('**/api/v1/features', (route) =>
    route.fulfill({ json: { enabled: ['bills', 'accounts'] } }),
  );
  await page.route('**/api/v1/accounts', (route) => route.fulfill({ json: accounts }));
}

test('accounts are added in Settings, keeping only the last four digits', async ({ page }) => {
  await mockSignedIn(page);
  const accounts: object[] = [];
  await withAccounts(page, accounts);
  const added: unknown[] = [];
  await page.route('**/api/v1/spaces/sp1/accounts', (route) => {
    const body = route.request().postDataJSON() as object;
    added.push(body);
    accounts.push({ ...visa, ...body });
    return route.fulfill({ status: 201, json: { ...visa, ...body } });
  });

  await page.goto('/settings/accounts');
  await expect(page.getByRole('heading', { name: 'Payment accounts' })).toBeVisible();
  await expect(page.getByText('No accounts')).toBeVisible();
  await expectNoViolations(page);

  await page.getByRole('button', { name: 'Add account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add account' });

  // A type is needed.
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByText('Choose a type.')).toBeVisible();

  // The name is made from the details as they're entered.
  await dialog.getByLabel('Type').selectOption({ label: 'Credit card' });
  await dialog.getByLabel('Bank or card issuer (optional)').fill('Chase');
  await expect(dialog.getByLabel('Name')).toHaveValue('Chase credit card');

  // A full number is refused before anything is sent.
  await dialog.getByLabel('Last four digits (optional)').fill('42x');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByText('Enter only the last four digits.')).toBeVisible();
  expect(added).toEqual([]);

  await dialog.getByLabel('Last four digits (optional)').fill('4242');
  await expect(dialog.getByLabel('Name')).toHaveValue('Chase credit card (4242)');
  // Once the person names it, the details no longer change the name.
  await dialog.getByLabel('Name').fill('Visa');
  await dialog.getByLabel('Bank or card issuer (optional)').fill('Chase Bank');
  await expect(dialog.getByLabel('Name')).toHaveValue('Visa');
  await expectNoViolations(page);
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog).toBeHidden();
  expect(added).toEqual([
    { name: 'Visa', kind: 'credit_card', institution: 'Chase Bank', lastFour: '4242' },
  ]);
  const list = page.getByRole('list', { name: 'Accounts' });
  await expect(list).toContainText('Visa');
  await expect(list).toContainText('Credit card · Chase Bank · •••• 4242');
  await saveScreenshot(page, 'accounts');
});

test('a payment starts from the bill’s usual account, and another or none can be chosen', async ({
  page,
}) => {
  await withBills(page);
  await withAccounts(page, [visa, checking]);
  await page.route('**/api/v1/bills', (route) =>
    route.fulfill({ json: [{ ...bill('b3', 'Water', 4_500), defaultAccountId: 'a1' }] }),
  );
  await page.route('**/api/v1/totals?**', (route) =>
    route.fulfill({ json: { dueCents: 0, unknownCount: 0, paidCents: 0 } }),
  );
  const sent: unknown[] = [];
  await page.route('**/api/v1/spaces/*/occurrences/*/payments', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 201,
      json: {
        id: 'p1',
        occurrenceId: 'u1',
        paidOn: iso(0),
        amountCents: 4_500,
        source: 'manual',
        paidByName: 'Alex Example',
        accountId: null,
        confirmation: null,
        notes: null,
        voided: false,
        voidReason: null,
        voidedByName: null,
      },
    });
  });

  await page.goto('/');
  await page
    .getByRole('main')
    .getByRole('button', { name: /Water/ })
    .filter({ visible: true })
    .first()
    .click();
  await page
    .getByRole('dialog', { name: 'Water', exact: true })
    .getByRole('button', { name: 'Pay' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Pay Water' });
  const paidFrom = dialog.getByLabel('Paid from (optional)');
  await expect(paidFrom).toHaveValue('a1');
  await expect(paidFrom.locator('option')).toHaveText(['None', 'Visa (•••• 4242)', 'Checking']);
  await expectNoViolations(page);
  await saveScreenshot(page, 'pay-from-account');

  await paidFrom.selectOption({ label: 'None' });
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([expect.objectContaining({ amountCents: 4_500, accountId: null })]);
});

test('a bill’s usual account is chosen in its details, from the person’s own accounts', async ({
  page,
}) => {
  await withBills(page);
  await withAccounts(page, [visa, { ...checking, archived: true }]);
  await page.route('**/api/v1/spaces/*/categories', (route) => route.fulfill({ json: [] }));
  let water: object = bill('b3', 'Water', 4_500);
  await page.route('**/api/v1/bills', (route) => route.fulfill({ json: [water] }));
  const saved: unknown[] = [];
  await page.route('**/api/v1/spaces/sp1/bills/b3', (route) => {
    saved.push(route.request().postDataJSON());
    water = { ...water, defaultAccountId: 'a1' };
    return route.fulfill({ json: water });
  });

  await page.goto('/bills');
  await page.getByRole('button', { name: /Water/ }).filter({ visible: true }).first().click();
  await page
    .getByRole('dialog', { name: 'Water', exact: true })
    .getByRole('button', { name: 'Edit' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Edit Water' });
  await dialog.getByRole('button', { name: /Details/ }).click();
  const usual = dialog.getByLabel('Usually paid from (optional)');
  // An archived account isn't offered.
  await expect(usual.locator('option')).toHaveText(['None', 'Visa (•••• 4242)']);
  await usual.selectOption({ label: 'Visa (•••• 4242)' });
  await expectNoViolations(page);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  expect(saved).toEqual([expect.objectContaining({ defaultAccountId: 'a1' })]);
  // The bill shows it, once saved.
  await expect(page.getByRole('dialog', { name: 'Water', exact: true })).toContainText(
    'Usually paid fromVisa (•••• 4242)',
  );
});
