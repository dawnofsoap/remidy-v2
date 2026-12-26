import { defineFeature } from '../../core/feature.ts';
import { accountRoutes } from './routes.ts';

/** Accounts that pay bills, each belonging to a person. */
export const accounts = defineFeature({
  name: 'accounts',
  // Off until the screens are finished and tried for real.
  flagged: true,
  routes: accountRoutes,
});

// For Bills: the account a bill or payment uses must be one its owner can choose.
export { checkAccountChoice, stillUsable } from './repo.ts';
