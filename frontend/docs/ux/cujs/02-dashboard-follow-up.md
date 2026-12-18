# CUJ 02: Follow up from the dashboard

**Actor:** Company admin or branch manager. Any company member can open the dashboard
(`IsCompanyMember` in `backend/apps/core/api/dashboard.py`).
**Platform:** Desktop web, 1280px and wider.
**Frequency:** Start of the working day.

## Goal

See in seconds what needs attention today, and get to the record that needs it in one click.

## Preconditions

- Signed in and linked to a company.

## Steps

1. Open the app. The dashboard is the landing page.
2. Read the headline figures: sales, purchases, receivables, payables.
3. See what needs attention: drafts waiting to be posted, products low on stock.
4. Click an item and land on the exact list or record, already filtered.
5. Act on it (post the draft, see the product), then come back.

## Success criteria

- Each figure says what period it covers. All-time totals are labelled as such.
- "Drafts" lands on the Sales list with the drafts tab selected. "Low stock" lands on Inventory with the
  low-stock filter on. Neither lands on an unfiltered list.
- A draft or invoice number on the dashboard opens that invoice.
- Loading, empty ("nothing needs attention") and error states each have a next step.

## Failure states to handle

- The summary endpoint fails: an error card with a retry button. The figures are never shown as 0.
- No permission for a section: say so, without a blank card.

## Out of scope

Charts and trends, which need period figures the summary endpoint does not return yet.
