import { z } from 'zod';

export const ACCOUNT_NAME_MAX = 50;
export const INSTITUTION_MAX = 100;

export const accountKind = z.enum(['checking', 'savings', 'credit_card', 'cash', 'other'], {
  error: 'Choose a type from the list.',
});
export type AccountKind = z.infer<typeof accountKind>;

const accountName = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(ACCOUNT_NAME_MAX, `Use ${String(ACCOUNT_NAME_MAX)} characters or fewer.`);

/** Blank means none, so a cleared field removes the value. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${String(max)} characters or fewer.`)
    .transform((value) => value || null)
    .nullable();

/** Only the last four digits are ever kept, never a full card or account number. */
const lastFour = z
  .string()
  .trim()
  .regex(/^(\d{4})?$/, 'Enter only the last four digits.')
  .transform((value) => value || null)
  .nullable();

export const accountResponse = z.object({
  id: z.string(),
  /** The owner's personal space. */
  spaceId: z.string(),
  name: z.string(),
  /** Every account added in v2 has one. Null only for any saved before a type was needed. */
  kind: accountKind.nullable(),
  institution: z.string().nullable(),
  lastFour: z.string().nullable(),
  /** Hidden from choices, but kept for the bills and payments that used it. */
  archived: z.boolean(),
});
export type AccountResponse = z.infer<typeof accountResponse>;

export const accountParams = z.object({
  accountId: z.uuid('That isn’t a valid account.'),
});

export const createAccountRequest = z.object({
  name: accountName,
  kind: accountKind,
  institution: optionalText(INSTITUTION_MAX).default(null),
  lastFour: lastFour.default(null),
});
export type CreateAccountRequest = z.input<typeof createAccountRequest>;

export const updateAccountRequest = z.object({
  name: accountName.optional(),
  kind: accountKind.optional(),
  institution: optionalText(INSTITUTION_MAX).optional(),
  lastFour: lastFour.optional(),
  archived: z.boolean().optional(),
});
export type UpdateAccountRequest = z.input<typeof updateAccountRequest>;
