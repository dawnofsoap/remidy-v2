import { activityLog, billOccurrence, payment, paymentAccount } from '@remidy/db';
import { addDays } from '@remidy/domain';
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { recordAutopay } from './payments.repo.ts';
import { call, create, ids, now, test, useBillsHarness } from './testing.ts';

useBillsHarness();

async function newAccount(spaceId: string, name: string, archived = false) {
  const [row] = await test.database.orm
    .insert(paymentAccount)
    .values({ spaceId, name, archivedAt: archived ? sql`now()` : null })
    .returning({ id: paymentAccount.id });
  return row?.id ?? '';
}

const once = (firstDue: string) => ({ schedule: { kind: 'once', firstDue } });
const billsUrl = (spaceId = ids.alicePersonal) => `/api/v1/spaces/${spaceId}/bills`;

async function dueOf(billId: string) {
  const [row] = await test.database.orm
    .select({ id: billOccurrence.id })
    .from(billOccurrence)
    .where(eq(billOccurrence.billId, billId))
    .orderBy(asc(billOccurrence.dueOn));
  return row?.id ?? '';
}

const pay = (occurrenceId: string, extra: object = {}) =>
  call(
    'alice',
    'POST',
    `/api/v1/spaces/${ids.alicePersonal}/occurrences/${occurrenceId}/payments`,
    {
      paidOn: now(),
      amountCents: 4500,
      ...extra,
    },
  );

describe('a bill’s default account', () => {
  it('is saved, returned, and recorded', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, { defaultAccountId: accountId });
    expect(bill).toMatchObject({ defaultAccountId: accountId });
    const [entry] = await test.database.orm
      .select({ after: activityLog.after })
      .from(activityLog)
      .where(and(eq(activityLog.entityId, bill.id), eq(activityLog.action, 'created')));
    expect(entry?.after).toMatchObject({ defaultAccountId: accountId });
  });

  it('is optional, so a bill without one still saves', async () => {
    expect(await create('alice', ids.alicePersonal)).toMatchObject({ defaultAccountId: null });
  });

  it('can be changed and cleared', async () => {
    const first = await newAccount(ids.alicePersonal, 'Visa');
    const second = await newAccount(ids.alicePersonal, 'Checking');
    const bill = await create('alice', ids.alicePersonal, { defaultAccountId: first });
    const url = `${billsUrl()}/${bill.id}`;
    expect((await call('alice', 'PATCH', url, { defaultAccountId: second })).json()).toMatchObject({
      defaultAccountId: second,
    });
    expect((await call('alice', 'PATCH', url, { defaultAccountId: null })).json()).toMatchObject({
      defaultAccountId: null,
    });
  });

  it.each([
    ['someone else’s', () => newAccount(ids.bobPersonal, 'Bob’s card'), 'one of your accounts'],
    ['an archived one', () => newAccount(ids.alicePersonal, 'Old card', true), 'archived'],
  ])('refuses %s, beside the field', async (_case, makeAccount, message) => {
    const response = await call('alice', 'POST', billsUrl(), {
      name: 'Rent',
      expectedCents: 4500,
      isVariable: false,
      ...once(now()),
      categoryId: null,
      autopay: false,
      url: null,
      notes: null,
      defaultAccountId: await makeAccount(),
    });
    expect(response.statusCode).toBe(422);
    const { fields } = response.json<{ error: { fields: { path: string; message: string }[] } }>()
      .error;
    expect(fields.map((field) => field.path)).toEqual(['defaultAccountId']);
    expect(fields[0]?.message).toContain(message);
  });

  it('keeps the account from being deleted while a bill uses it', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    await create('alice', ids.alicePersonal, { defaultAccountId: accountId });
    await expect(
      test.database.orm.delete(paymentAccount).where(eq(paymentAccount.id, accountId)),
    ).rejects.toThrow();
  });
});

describe('the account on a payment', () => {
  it('starts from the bill’s default', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, {
      ...once(now()),
      defaultAccountId: accountId,
    });
    expect((await pay(await dueOf(bill.id))).json()).toMatchObject({ accountId });
  });

  it('can be another of the person’s accounts, or none', async () => {
    const usual = await newAccount(ids.alicePersonal, 'Visa');
    const other = await newAccount(ids.alicePersonal, 'Checking');
    const first = await create('alice', ids.alicePersonal, {
      ...once(now()),
      defaultAccountId: usual,
    });
    expect((await pay(await dueOf(first.id), { accountId: other })).json()).toMatchObject({
      accountId: other,
    });
    const second = await create('alice', ids.alicePersonal, {
      ...once(now()),
      defaultAccountId: usual,
    });
    expect((await pay(await dueOf(second.id), { accountId: null })).json()).toMatchObject({
      accountId: null,
    });
  });

  it('refuses someone else’s account', async () => {
    const theirs = await newAccount(ids.bobPersonal, 'Bob’s card');
    const bill = await create('alice', ids.alicePersonal, once(now()));
    const response = await pay(await dueOf(bill.id), { accountId: theirs });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: { fields: [{ path: 'accountId' }] } });
  });

  it('is none when the bill’s default was archived since', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, {
      ...once(now()),
      defaultAccountId: accountId,
    });
    await test.database.orm
      .update(paymentAccount)
      .set({ archivedAt: sql`now()` })
      .where(eq(paymentAccount.id, accountId));
    expect((await pay(await dueOf(bill.id))).json()).toMatchObject({ accountId: null });
  });

  it('is part of the record, so it can’t be changed afterwards', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, once(now()));
    const { id } = (await pay(await dueOf(bill.id))).json<{ id: string }>();
    await expect(
      test.database.orm.update(payment).set({ accountId }).where(eq(payment.id, id)),
    ).rejects.toThrow();
  });

  it('is the bill’s default for auto-pay', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, {
      ...once(addDays(now(), -1)),
      autopay: true,
      defaultAccountId: accountId,
    });
    await recordAutopay(test.database.orm);
    const rows = await test.database.orm
      .select({ accountId: payment.accountId })
      .from(payment)
      .where(eq(payment.occurrenceId, await dueOf(bill.id)));
    expect(rows).toEqual([{ accountId }]);
  });
});

describe('moving a bill to the household', () => {
  it('leaves its account behind, since an account is its owner’s', async () => {
    const accountId = await newAccount(ids.alicePersonal, 'Visa');
    const bill = await create('alice', ids.alicePersonal, { defaultAccountId: accountId });
    const response = await call('alice', 'POST', `${billsUrl()}/${bill.id}/move`, {
      toSpaceId: ids.household,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ defaultAccountId: null, spaceId: ids.household });
  });
});
