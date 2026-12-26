# Feature: Payment accounts

**Status:** Building
**Issue:** None yet; milestone 5.5

## Problem
People want to see which account pays each bill.

## In scope
- Payment accounts: a name and a type (checking, savings, credit card, cash, other), and optionally the institution
  and the last four digits. As in v1, the name is made from the other details, such as "Chase credit card (4242)",
  until the person types their own
- A default account on each bill, and the account on each payment, defaulting to the bill's
- Bringing in v1's accounts from the same export used in milestone 5, and linking them to the bills already imported

## Out of scope
- Full card or account numbers. Only the last four digits, ever
- Card or bank artwork. v1 had it, but its licenses would need checking first, since this repo is public
- Bank connections and balances

## Behavior
- Given an account, then it belongs to a person, like a bill: it lives in its owner's personal space and shows its
  owner, "You" or the owner's name. Nobody else sees it unless it's shared.
- Given someone in a household (with Sharing), when they add or edit an account, then a Household toggle shares it
  with the household, off by default. While it's on, members see it and can choose it on bills and payments.
  Turned off, the household no longer sees it. Its owner, and the household's managers and owners, can flip it.
- Given a bill or payment shared with the household whose account isn't shared (with Sharing), then other members
  see the account's name and last four digits. They can't choose it for anything else.
- Given a household manager or owner (with Sharing), then they can add an account for any member, and give a
  shared one to another member, as with bills. One they give to someone else is shared, so they keep sight of it.
- Given an account that payments used, then it can't be deleted, only archived.
- Given a payment, when it's recorded, then the account defaults to the bill's, and can be changed or left empty.
- Given v1's export, when its accounts are brought in, then each matches an existing account by name or is created,
  as the importing person's, and each v2 bill named like a v1 bill with that account gets it as its default, after a
  review like milestone 5's.
  Bills already given an account in v2 keep it.

## Data
Table `payment_account`, since Better Auth already uses `account`, with a `default_account_id` on `bill` and `account_id` on `payment`, both
restricted. `payment_account.space_id` is the owner's personal space, and Sharing adds `payment_account.household_id`, as on bills.

## API
- `GET /api/v1/accounts`, every account the caller can see, like bills
- `POST /api/v1/spaces/:spaceId/accounts`, and `PATCH`, `DELETE /api/v1/spaces/:spaceId/accounts/:accountId`,
  through the account's space, for a manager of it. With Sharing, a household's managers and owners can also change
  its shared accounts, add accounts for any member, and give shared ones to another member

## Screens
- **Accounts** in Settings: your own and those shared with your household, each with its owner, and a list with Add
  and one form per account. The form has the Household toggle, and for a household manager an owner choice.
- **The bill wizard** gains a default account on its Details step, and the payment sheet an account choice.
- **The bill view** shows the bill's default account.
- Each account in the list has an icon for its type, and its last four digits show as "•••• 4242".

## Depends on
Bills, payments, the v1 import, and the activity log.

## Done when
- [ ] Every rule under Behavior has a test
- [ ] Wrong-space and wrong-role requests are rejected, with tests, including another member's account that isn't
      shared
- [ ] Sample data includes accounts
