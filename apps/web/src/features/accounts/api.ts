import {
  accountResponse,
  type AccountKind,
  type AccountResponse,
  type CreateAccountRequest,
  type UpdateAccountRequest,
} from '@remidy/contracts';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../core/session.ts';

export type Account = AccountResponse;

export const ACCOUNTS_KEY = ['accounts'];

const base = (spaceId: string) => `/api/v1/spaces/${spaceId}/accounts`;

/** Every account the person can see, archived ones included. */
export const fetchAccounts = (signal: AbortSignal) =>
  apiRequest('GET', '/api/v1/accounts', { schema: z.array(accountResponse), signal });

export const createAccount = (spaceId: string, fields: CreateAccountRequest) =>
  apiRequest('POST', base(spaceId), { body: fields, schema: accountResponse });

export const updateAccount = (spaceId: string, id: string, changes: UpdateAccountRequest) =>
  apiRequest('PATCH', `${base(spaceId)}/${id}`, { body: changes, schema: accountResponse });

export const deleteAccount = (spaceId: string, id: string) =>
  apiRequest('DELETE', `${base(spaceId)}/${id}`);

export const KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit_card: 'Credit card',
  cash: 'Cash',
  other: 'Other',
};

/** The last four digits as they're shown, after dots standing for the rest. */
export const maskedLastFour = (lastFour: string) => `•••• ${lastFour}`;

/**
 * How an account is named in a choice or a payment: its name, and its last four digits unless the
 * name already has them.
 */
export const accountLabel = (account: Pick<Account, 'name' | 'lastFour'>) =>
  account.lastFour && !account.name.includes(account.lastFour)
    ? `${account.name} (${maskedLastFour(account.lastFour)})`
    : account.name;

/** A name made from what's known, such as “Chase credit card (4242)”, until the person names it. */
export function suggestedName(fields: {
  kind: AccountKind | '';
  institution: string;
  lastFour: string;
}): string {
  if (fields.kind === 'cash') return 'Cash';
  const institution = fields.institution.trim();
  const kind = fields.kind ? KIND_LABELS[fields.kind] : '';
  const parts = [
    institution,
    institution ? kind.toLowerCase() : kind,
    /^\d{4}$/.test(fields.lastFour.trim()) ? `(${fields.lastFour.trim()})` : '',
  ];
  return parts.filter(Boolean).join(' ');
}

/**
 * Every account the person can see. With the feature off the list is empty, rather than retried,
 * so screens that offer accounts simply don't.
 */
export const useAccounts = () =>
  useQuery({
    queryKey: ACCOUNTS_KEY,
    queryFn: ({ signal }) => fetchAccounts(signal),
    retry: false,
  });

/** The account, if it can still be chosen, or '' when it's missing or archived. */
export const usableOf = (accounts: Account[], id: string | null | undefined) =>
  accounts.some((account) => account.id === id && !account.archived) ? (id ?? '') : '';
