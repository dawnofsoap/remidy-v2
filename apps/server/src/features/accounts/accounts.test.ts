import type { AccountResponse } from '@remidy/contracts';
import { activityLog, bill, membership, paymentAccount, space, user } from '@remidy/db';
import { startTestDatabase, type TestDatabase } from '@remidy/db/testing';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../core/app.ts';
import type { Authorize } from '../../core/feature.ts';
import { accounts } from './index.ts';

// Who may call these routes is covered by permissions.test.ts, against real sign-in. Here the
// caller is always a manager of the space in the address, so the tests are about what the routes do.
const PUBLIC_URL = 'https://remidy.test';
const ACTOR = 'alice';

let test: TestDatabase;
let app: FastifyInstance;
let spaceId: string;
let otherSpaceId: string;
let householdId: string;

const authorize: Authorize = (_access, request) =>
  Promise.resolve({
    user: { userId: ACTOR, email: 'alice@example.com', name: 'Alice', isInstanceAdmin: false },
    space: { id: (request.params as { spaceId?: string }).spaceId ?? '', role: 'manager' },
  });

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  app.inject({
    method,
    url,
    headers: { origin: PUBLIC_URL },
    ...(payload ? { payload } : {}),
  });
const base = (id = spaceId) => `/api/v1/spaces/${id}/accounts`;
const list = async () => (await call('GET', '/api/v1/accounts')).json<AccountResponse[]>();
/** Every account needs a type, so these use Checking unless a test says otherwise. */
const create = (fields: object, id = spaceId) =>
  call('POST', base(id), { kind: 'checking', ...fields });
const created = async (fields: object) => (await create(fields)).json<AccountResponse>();
const update = (accountId: string, changes: object) =>
  call('PATCH', `${base()}/${accountId}`, changes);
const history = (entityId: string) =>
  test.database.orm
    .select({ action: activityLog.action, before: activityLog.before, after: activityLog.after })
    .from(activityLog)
    .where(and(eq(activityLog.entityId, entityId), eq(activityLog.actorId, ACTOR)))
    .orderBy(activityLog.id);

async function newSpace(name: string, kind: 'personal' | 'shared', member?: string) {
  const { orm } = test.database;
  const [row] = await orm.insert(space).values({ name, kind }).returning({ id: space.id });
  const id = row?.id ?? '';
  if (member) await orm.insert(membership).values({ userId: member, spaceId: id, role: 'owner' });
  return id;
}

beforeAll(async () => {
  test = await startTestDatabase();
  await test.database.migrate();
  app = buildApp({
    database: test.database,
    features: [accounts],
    enabledFeatures: ['accounts'],
    authorize,
    publicUrl: PUBLIC_URL,
  });
  await app.ready();
}, 180_000);

afterAll(async () => {
  await app.close();
  await test.stop();
});

beforeEach(async () => {
  const { orm } = test.database;
  await orm.execute(
    sql`truncate activity_log, bill, payment_account, membership, space, "user" cascade`,
  );
  for (const name of ['alice', 'bob']) {
    await orm.insert(user).values({ id: name, name, email: `${name}@example.com` });
  }
  spaceId = await newSpace('Alice', 'personal', 'alice');
  otherSpaceId = await newSpace('Bob', 'personal', 'bob');
  householdId = await newSpace('Household', 'shared', 'alice');
});

describe('adding an account', () => {
  it('saves every field, trimmed, and records it', async () => {
    const response = await create({
      name: '  Everyday checking ',
      kind: 'checking',
      institution: ' First Example Bank ',
      lastFour: '0042',
    });
    expect(response.statusCode).toBe(201);
    const account = response.json<AccountResponse>();
    expect(account).toMatchObject({
      spaceId,
      name: 'Everyday checking',
      kind: 'checking',
      institution: 'First Example Bank',
      lastFour: '0042',
      archived: false,
    });
    expect(await history(account.id)).toEqual([
      {
        action: 'created',
        before: null,
        after: {
          name: 'Everyday checking',
          kind: 'checking',
          institution: 'First Example Bank',
          lastFour: '0042',
        },
      },
    ]);
  });

  it('needs only a name and a type', async () => {
    expect(await created({ name: 'Cash', kind: 'cash' })).toMatchObject({
      name: 'Cash',
      kind: 'cash',
      institution: null,
      lastFour: null,
    });
  });

  it.each([
    ['no name', { name: '  ' }, 'body.name'],
    ['a full card number', { name: 'Card', lastFour: '4111111111111111' }, 'body.lastFour'],
    ['letters for the last four', { name: 'Card', lastFour: '12ab' }, 'body.lastFour'],
    ['a type not on the list', { name: 'Card', kind: 'crypto' }, 'body.kind'],
    ['no type', { name: 'Card', kind: undefined }, 'body.kind'],
    ['taking the type away', { name: 'Card', kind: null }, 'body.kind'],
  ])('refuses %s, saying which field', async (_case, fields, path) => {
    const response = await create(fields);
    expect(response.statusCode).toBe(422);
    expect(response.json<{ error: { fields: { path: string }[] } }>().error.fields).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
  });

  it('refuses a name already used in the space, whatever its case', async () => {
    await create({ name: 'Visa' });
    const response = await create({ name: 'VISA' });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'duplicate' } });
  });

  it('allows the same name for someone else', async () => {
    await create({ name: 'Visa' });
    expect((await create({ name: 'Visa' }, otherSpaceId)).statusCode).toBe(201);
  });

  it('refuses a household’s space, since an account belongs to a person', async () => {
    const response = await create({ name: 'Joint checking' }, householdId);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: { code: 'not_personal' } });
  });

  it('can’t store a full number even past the API', async () => {
    await expect(
      test.database.orm
        .insert(paymentAccount)
        .values({ spaceId, name: 'Card', lastFour: '4111111111111111' }),
    ).rejects.toThrow();
  });
});

describe('listing', () => {
  it('shows only the caller’s own accounts, archived ones too, in name order', async () => {
    await create({ name: 'visa' });
    const old = await created({ name: 'Amex' });
    await update(old.id, { archived: true });
    await create({ name: 'Bob’s card' }, otherSpaceId);
    expect((await list()).map(({ name, archived }) => ({ name, archived }))).toEqual([
      { name: 'Amex', archived: true },
      { name: 'visa', archived: false },
    ]);
  });
});

describe('changing an account', () => {
  it('changes fields, clears blank ones, and records only what changed', async () => {
    const account = await created({ name: 'Visa', institution: 'Example Bank', lastFour: '1234' });
    const response = await update(account.id, {
      name: 'Visa',
      institution: '',
      lastFour: '9876',
    });
    expect(response.json()).toMatchObject({ name: 'Visa', institution: null, lastFour: '9876' });
    expect((await history(account.id)).at(-1)).toEqual({
      action: 'updated',
      before: { institution: 'Example Bank', lastFour: '1234' },
      after: { institution: null, lastFour: '9876' },
    });
  });

  it('archives and restores', async () => {
    const account = await created({ name: 'Visa' });
    expect((await update(account.id, { archived: true })).json()).toMatchObject({
      archived: true,
    });
    expect((await update(account.id, { archived: false })).json()).toMatchObject({
      archived: false,
    });
  });

  it('records nothing when nothing changed', async () => {
    const account = await created({ name: 'Visa' });
    await update(account.id, { name: 'Visa' });
    expect((await history(account.id)).map((entry) => entry.action)).toEqual(['created']);
  });

  it('can’t reach another person’s account', async () => {
    const theirs = (await create({ name: 'Theirs' }, otherSpaceId)).json<AccountResponse>();
    expect((await update(theirs.id, { name: 'Mine now' })).statusCode).toBe(404);
    expect((await call('DELETE', `${base()}/${theirs.id}`)).statusCode).toBe(404);
  });
});

describe('deleting an account', () => {
  it('refuses one a bill uses, and asks to archive it instead', async () => {
    const account = await created({ name: 'Visa' });
    await test.database.orm.insert(bill).values({
      spaceId,
      name: 'Rent',
      schedule: { kind: 'once', firstDue: '2026-01-01' },
      defaultAccountId: account.id,
    });
    const response = await call('DELETE', `${base()}/${account.id}`);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'in_use' } });
    expect(await list()).toHaveLength(1);
  });

  it('removes one nothing uses, and records it', async () => {
    const account = await created({ name: 'Visa', lastFour: '1234' });
    expect((await call('DELETE', `${base()}/${account.id}`)).statusCode).toBe(204);
    expect(await list()).toEqual([]);
    expect((await history(account.id)).at(-1)).toMatchObject({
      action: 'deleted',
      after: null,
      before: { name: 'Visa', lastFour: '1234', archived: false },
    });
  });
});
