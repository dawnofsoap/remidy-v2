import { defineFeature } from '../../core/feature.ts';
import { AccountsSection } from './components/AccountsSection.tsx';

/** The accounts that pay bills, each one the person's own, in Settings. */
export const accounts = defineFeature({
  name: 'accounts',
  flagged: true,
  routes: [],
  nav: [],
  settings: [{ slug: 'accounts', title: 'Payment accounts', component: AccountsSection }],
});

// For Bills: a bill's default account, and the account on a payment.
export { AccountField } from './components/AccountField.tsx';
export { KindIcon } from './components/KindIcon.tsx';
export { accountLabel, usableOf, useAccounts, type Account } from './api.ts';
