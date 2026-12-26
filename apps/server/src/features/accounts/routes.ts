import {
  accountParams,
  accountResponse,
  createAccountRequest,
  updateAccountRequest,
} from '@remidy/contracts';
import { z } from 'zod';
import { defineRoute, type FeatureDependencies } from '../../core/feature.ts';
import { createAccount, deleteAccount, listAccounts, updateAccount } from './repo.ts';

const BASE = '/api/v1/spaces/:spaceId/accounts';

export const accountRoutes = ({ database: { orm } }: FeatureDependencies) => [
  defineRoute({
    method: 'GET',
    url: '/api/v1/accounts',
    access: 'signed-in',
    response: z.array(accountResponse),
    handler: ({ user }) => listAccounts(orm, user.userId),
  }),
  defineRoute({
    method: 'POST',
    url: BASE,
    access: { space: 'manager' },
    body: createAccountRequest,
    response: accountResponse,
    status: 201,
    handler: ({ space, user, body }) => createAccount(orm, space.id, user.userId, body),
  }),
  defineRoute({
    method: 'PATCH',
    url: `${BASE}/:accountId`,
    access: { space: 'manager' },
    params: accountParams,
    body: updateAccountRequest,
    response: accountResponse,
    handler: ({ space, user, params, body }) =>
      updateAccount(orm, space.id, params.accountId, user.userId, body),
  }),
  defineRoute({
    method: 'DELETE',
    url: `${BASE}/:accountId`,
    access: { space: 'manager' },
    params: accountParams,
    response: z.null(),
    status: 204,
    handler: async ({ space, user, params }) => {
      await deleteAccount(orm, space.id, params.accountId, user.userId);
      return null;
    },
  }),
];
