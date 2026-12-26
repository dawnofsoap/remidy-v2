# Feature: Bills and occurrences

**Status:** Stabilizing, until the owner's real bills are imported and run for a month
**Issue:** None; tracked by milestone 3

## Problem
People need to see what's due and when, without working out dates themselves. v1 calculated due dates in three
places that disagreed, so Remidy needs one tested rule that every screen uses.

## In scope
- Bills: name, expected amount or "varies", schedule, category, owner, auto-pay flag, link, notes, and, with Sharing, a
  Household toggle
- Schedules: once, or every N weeks, months or years from a first due date, with an optional last date
- Occurrences: each due date, generated 13 months ahead and kept for history
- The agenda on Home: overdue, what's left this month, and what's coming after
- A Bills page to add, edit, archive and delete bills

## Out of scope
- Marking paid, payments and the calendar view, which arrive in milestone 4
- Payment accounts, which arrive in milestone 5
- Moving dates off weekends or holidays. Bills show the biller's real date
- Reminders, which arrive in milestone 7
- "Paid by" for shared bills, which arrives with Sharing, since there are no other members yet

## Behavior
- Given a first due date and "every N months", then each date keeps the first date's day of the month, or the last
  day of a shorter month. Jan 31 gives Feb 28 (29 in a leap year), then Mar 31, never drifting to the 28th.
- Given "every N weeks", then each date is 7 × N days after the last.
- Given "once", then there's exactly one occurrence.
- Given a last date, then nothing is due after it.
- Given a new bill, then its occurrences start at the beginning of this month, or its first due date if that's
  later, and reach 13 months from today. A date earlier this month shows as overdue, but a bill started years ago
  doesn't arrive with years of unpaid dates. An hourly job keeps every bill 13 months ahead, and running it twice
  changes nothing.
- Given today, then "today" is the bill's space's date in that space's time zone, and a bill due before it with
  no payment is overdue.
- Given an edit to a bill, then only future occurrences change. Past ones keep the name, category and amount
  they had.
- Given a bill with no payments, then it can be deleted, with its occurrences. Once payments exist (milestone 4),
  the database refuses, and it can only be archived, which stops new occurrences but keeps the past.
- Given a category that bills use, then it can't be deleted, only archived.
- Given a variable bill, then its expected amount is optional and shown as "varies".
- Given any bill, then it shows its owner: "You" for your own, or the owner's name, with "Household" beside it while
  it's shared, such as "Alex · Household".
- Given someone in a household (with Sharing), when they add or edit a bill, then a Household toggle shares it with
  the household. It's off by default, except for a bill a manager gives to someone else. Without a household there's
  no toggle.
- Given a bill that isn't shared, then nobody but its owner ever sees it, including other members of the same
  household.
- Given a bill, when its owner or one of the household's managers or owners turns the toggle on or off, then the
  household sees the bill with its whole history, or none of it. The bill and its due dates stay where they are,
  and its owner doesn't change. Each change is recorded in the owner's space and the household's.
- Given a shared bill, then its owner, and the household's managers and owners, can change it.
- Given a household manager or owner (with Sharing), when they add a bill, then they choose its owner from the
  household's members, themselves by default. A bill they give to someone else is shared, so they keep sight of it.
- Given a shared bill, when a household manager or owner gives it to another member, then it moves to that member's
  personal space with all its due dates and payments, in one transaction, and stays shared. The change is recorded
  in both personal spaces and the household's. The new owner can unshare it later, like any of their own.
- Given a bill's category, then it comes from the household's list if the person has a household, or their own if
  not. That holds for personal bills too, so one filter covers everything they see.
- Given someone who leaves a household (with Sharing), then their bills stop being shared, and household categories
  their bills use are copied into their own list, and the bills point at the copies.
- Every create, edit, archive and delete is recorded in the activity log.

## Data
Tables `bill` and `bill_occurrence`, as in `DESIGN.md` section 6. `bill.category_id` may point at a category in
the household that owns the person's lists, which resolves open decision 2. The database checks that the category
belongs to the bill's space, or to a household its owner belongs to. A unique `(bill_id, due_on)` keeps generation
safe to repeat. `bill.space_id` is the owner's personal space. Sharing adds `bill.household_id`, the household it's
shared with or null, and the database checks that the owner belongs to it.

## API
Reading covers the caller's own bills and those shared with their household, never one chosen space. Changing goes
through the bill's space, so the usual role check applies. With Sharing, a household's managers and owners can also
change its shared bills, add bills for any member, and give shared ones to another member.

| Route | Access | Errors |
|---|---|---|
| `GET /api/v1/bills` all the caller's bills | signed-in | |
| `GET /api/v1/agenda?from&to`: overdue, plus the range, up to 400 days | signed-in | 422 bad range |
| `POST /api/v1/spaces/:spaceId/bills` in the caller's personal space, or with Sharing the household's, naming the owner | manager | 422, 404 |
| `PATCH /api/v1/spaces/:spaceId/bills/:billId`, including `archived` | manager | 422, 404 |
| `DELETE /api/v1/spaces/:spaceId/bills/:billId` | manager | 404, 409 has payments |

## Screens
- **Home** becomes the agenda: Overdue, then the rest of this month, then later months, each row showing the bill,
  amount, due date, and its owner, with Household while it's shared. States: loading, an empty first-run state that offers to add a bill,
  and error.
- **Bills** in the main navigation: every bill with its schedule in words, such as "Monthly on the 31st", and an Add
  button. One form for adding and editing, using the date and money fields, as a bottom sheet on phones.

## Depends on
Spaces, categories, the activity log, the job runner, and `domain` dates and money.

## Lessons from v1
- Due dates were calculated in the backend, the scheduler and the browser, and disagreed. They now come from one
  function in `domain`, with property tests.
- `due_day` was removed after features depended on it. The schedule is one rule with an anchor date.
- Deleting a bill deleted its payments. The database refuses to delete a bill with past occurrences.
- Paying a variable bill overwrote its amount. Occurrences copy the expected amount, and payments hold the actual
  one (milestone 4).
- Stats grouped by the current category. Occurrences copy the category, so reports read what it was.

## Done when
- [ ] Every rule under Behavior has a test, with property tests for schedules
- [ ] Wrong-space and wrong-role requests are rejected, with tests, including another member's bill that isn't shared
- [ ] One end-to-end test covers adding a bill and seeing it on the agenda, at desktop and phone sizes
- [ ] Docs updated
- [ ] Your real bills show the correct due dates, which is milestone 3's exit test
