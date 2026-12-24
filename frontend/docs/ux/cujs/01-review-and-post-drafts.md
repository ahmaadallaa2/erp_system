# CUJ 01: Review and post draft invoices

**Actor:** Sales manager (sales) or purchase manager (purchases). Company admins can also post.
Accountants cannot post invoices (`ROLE_ACTIONS["sales.invoice.post"]` in `backend/apps/users/roles.py`).
**Platform:** Desktop web, 1280px and wider. Keyboard and mouse.
**Frequency:** Daily, a few to a few dozen drafts.

## Goal

Turn correct drafts into posted invoices, and be sure of what was posted. Posting creates a journal
entry and a stock movement, and the screen offers no undo.

## Preconditions

- Signed in with a role that can post, for the invoice's branch.
- At least one draft exists.

## Steps

1. Open Sales (or Purchases) from the sidebar.
2. Narrow the list to drafts.
3. Open a draft and read its lines: product, quantity, unit, unit price, line total.
4. Confirm the total matches the lines and the customer (or supplier) is right.
5. Post it.
6. See that it was posted, and carry on with the next draft without starting over.

## Success criteria

- Every line is visible before the action that cannot be undone, in the same place as that action.
- A keyboard user gets from one posted draft to the next in a few key presses. Focus never drops to
  the top of the page.
- After posting, the totals, tab counts and status update without a reload.
- A user who cannot post sees why (403 reason), not a broken button.

## Failure states to handle

- Lines fail to load: the dialog says so and still lets the user cancel. It never posts unseen.
- Posting fails (stock, closed period, permission): the error appears in the dialog, and the draft stays.
- The last draft is posted: the drafts tab shows its empty state.

## Out of scope

Editing drafts, creating invoices, bulk posting (see the audit report).
