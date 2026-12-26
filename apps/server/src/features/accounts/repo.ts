import type { AccountResponse } from '@remidy/contracts';
import { membership, paymentAccount, type Orm, type Transaction } from '@remidy/db';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { recordActivity } from '../../core/activity.ts';
import { AppError } from '../../core/errors.ts';

const columns = {
  id: paymentAccount.id,
  spaceId: paymentAccount.spaceId,
  name: paymentAccount.name,
  kind: paymentAccount.kind,
  institution: paymentAccount.institution,
  lastFour: paymentAccount.lastFour,
  archived: isNotNull(paymentAccount.archivedAt).mapWith(Boolean),
};

type Account = AccountResponse;
type Fields = Pick<Account, 'name' | 'kind' | 'institution' | 'lastFour'>;
/** Each field left out, or undefined, stays as it is. */
type Changes = { [Field in keyof Fields | 'archived']?: Account[Field] | undefined };
const FIELDS = ['name', 'kind', 'institution', 'lastFour', 'archived'] as const;

const NOT_FOUND = new AppError(404, 'not_found', 'That account wasn’t found.');
const duplicate = (name: string) =>
  new AppError(409, 'duplicate', `There’s already an account named “${name}”.`, [
    { path: 'name', message: 'There’s already an account with this name.' },
  ]);
const IN_USE = new AppError(
  409,
  'in_use',
  'Bills or payments use this account, so it can’t be deleted. Archive it instead to keep their history.',
);
const NOT_PERSONAL = new AppError(
  422,
  'not_personal',
  'An account belongs to a person, so add it in your own space, not a household’s.',
);

/** The Postgres error, which Drizzle may wrap in one or more errors. */
function pgError(error: unknown): { code?: string; message?: string } {
  for (let current = error; current; current = (current as { cause?: unknown }).cause) {
    const { code, message } = current as { code?: unknown; message?: unknown };
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return { code, ...(typeof message === 'string' ? { message } : {}) };
    }
  }
  return {};
}

/** Turns what the database refused into an answer the person can act on. */
async function guard<T>(name: string | undefined, change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    const { code, message } = pgError(error);
    if (code === '23505' && name !== undefined) throw duplicate(name);
    if (code === '23001' || code === '23503') throw IN_USE;
    // From the trigger that keeps accounts in personal spaces.
    if (code === '23514' && message?.includes('personal space')) throw NOT_PERSONAL;
    throw error;
  }
}

/** Every account the person can see, archived ones included, in name order regardless of case. */
export function listAccounts(orm: Orm | Transaction, userId: string): Promise<Account[]> {
  return orm
    .select(columns)
    .from(paymentAccount)
    .innerJoin(
      membership,
      and(eq(membership.spaceId, paymentAccount.spaceId), eq(membership.userId, userId)),
    )
    .orderBy(sql`lower(${paymentAccount.name})`, asc(paymentAccount.id));
}

export function createAccount(
  orm: Orm,
  spaceId: string,
  actorId: string,
  fields: Fields,
): Promise<Account> {
  return guard(fields.name, () =>
    orm.transaction(async (transaction) => {
      const [created] = (await transaction
        .insert(paymentAccount)
        .values({ spaceId, ...fields })
        .returning(columns)) as Account[];
      if (!created) throw new Error('The account was not created.');
      await recordActivity(transaction, {
        spaceId,
        actorId,
        entity: 'payment_account',
        entityId: created.id,
        action: 'created',
        before: null,
        after: fields,
      });
      return created;
    }),
  );
}

async function lockAccount(transaction: Transaction, spaceId: string, accountId: string) {
  const [current] = (await transaction
    .select(columns)
    .from(paymentAccount)
    .where(and(eq(paymentAccount.spaceId, spaceId), eq(paymentAccount.id, accountId)))
    .for('update')) as Account[];
  if (!current) throw NOT_FOUND;
  return current;
}

/** Changes, archives or restores an account, and records only what actually changed. */
export function updateAccount(
  orm: Orm,
  spaceId: string,
  accountId: string,
  actorId: string,
  changes: Changes,
): Promise<Account> {
  return guard(changes.name, () =>
    orm.transaction(async (transaction) => {
      const current = await lockAccount(transaction, spaceId, accountId);
      const fields = FIELDS.filter(
        (field) => changes[field] !== undefined && changes[field] !== current[field],
      );
      if (fields.length === 0) return current;

      const { archived, ...rest } = Object.fromEntries(
        fields.map((field) => [field, changes[field]]),
      ) as Changes;
      const [updated] = (await transaction
        .update(paymentAccount)
        .set({
          ...rest,
          ...(archived === undefined ? {} : { archivedAt: archived ? sql`now()` : null }),
          updatedAt: sql`now()`,
        })
        .where(and(eq(paymentAccount.spaceId, spaceId), eq(paymentAccount.id, accountId)))
        .returning(columns)) as Account[];
      if (!updated) throw NOT_FOUND;

      await recordActivity(transaction, {
        spaceId,
        actorId,
        entity: 'payment_account',
        entityId: accountId,
        action: 'updated',
        before: Object.fromEntries(fields.map((field) => [field, current[field]])),
        after: Object.fromEntries(fields.map((field) => [field, updated[field]])),
      });
      return updated;
    }),
  );
}

/** Deletes an account. One that bills or payments use is refused, and should be archived instead. */
export function deleteAccount(
  orm: Orm,
  spaceId: string,
  accountId: string,
  actorId: string,
): Promise<void> {
  return guard(undefined, () =>
    orm.transaction(async (transaction) => {
      const current = await lockAccount(transaction, spaceId, accountId);
      await transaction
        .delete(paymentAccount)
        .where(and(eq(paymentAccount.spaceId, spaceId), eq(paymentAccount.id, accountId)));
      const { name, kind, institution, lastFour, archived } = current;
      await recordActivity(transaction, {
        spaceId,
        actorId,
        entity: 'payment_account',
        entityId: accountId,
        action: 'deleted',
        before: { name, kind, institution, lastFour, archived },
        after: null,
      });
    }),
  );
}

/**
 * Checks an account can be chosen for a bill or payment in the space: one of its owner's, and not
 * archived. Another space's reads as missing, so its existence isn't revealed.
 */
export async function checkAccountChoice(
  orm: Orm | Transaction,
  spaceId: string,
  accountId: string,
  path: string,
): Promise<void> {
  const [found] = await orm
    .select({ archivedAt: paymentAccount.archivedAt })
    .from(paymentAccount)
    .where(and(eq(paymentAccount.id, accountId), eq(paymentAccount.spaceId, spaceId)));
  const refuse = (message: string) => new AppError(422, 'invalid', message, [{ path, message }]);
  if (!found) throw refuse('Choose one of your accounts.');
  if (found.archivedAt) throw refuse('That account is archived. Choose another.');
}

/** The account, if it can still be used, for a payment starting from its bill's default. */
export async function stillUsable(
  orm: Orm | Transaction,
  accountId: string | null,
): Promise<string | null> {
  if (!accountId) return null;
  const [found] = await orm
    .select({ id: paymentAccount.id })
    .from(paymentAccount)
    .where(and(eq(paymentAccount.id, accountId), isNull(paymentAccount.archivedAt)));
  return found?.id ?? null;
}
