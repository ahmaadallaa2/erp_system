# 0018. The dark theme, and the tools of a list

Date: 2026-12-27
Status: Accepted. Amended on 2026-12-30 by [ADR-0022](0022-one-identity.md): the dark theme is the default
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0013](0013-live-dashboard.md), [ADR-0007](0007-complete-erp-beside-the-evaluation.md)

## Context

A company with thousands of documents works in the lists all day. The filters were kept by each page in its own way, so they were gone after opening a document. Every list had fixed columns, and a draft could only be posted one at a time. Sales, purchases and stock had tables of their own beside the shared `DataTable`.

## Decision

**Dark theme**

1. A second set of values for the same tokens, under `data-theme="dark"`. No component has a dark style of its own. The ink frame stays, the sheet is a lighter ink, and what lies on it is lighter again.
2. Three tokens were split by their use: `--color-surface` (a field, a menu) from white, `--color-green-fill` (behind white words) from the green of a link, and `--color-danger-fill` in the same way.
3. Light is the default, because that is the look the leader approved. The user chooses light, dark or "as the device", kept on the device. Paper is always white.

**Lists**

4. Every filter, the order and the page of a list are in the address (`lib/filters.ts`). A reload, Back and a link show the same rows, and the way back from a document opens the list as it was left.
5. A saved view is a name for that address. Views and the chosen columns are kept on the device, for each user or list: they are a convenience and not data of the company.
6. Several drafts are posted or deleted with the endpoints that do one, one after the other and the oldest first. Each is a transaction of its own, so a refusal stops only its own document, and the reasons are listed. There is no endpoint for many.
7. Approvals (transfers, advances, payrolls, owners) are not offered for several at once. They are decisions about one document.
8. All lists use `DataTable`. The separate tables of invoices and stock are gone.

## Consequences

- A colour written in a component instead of a token is wrong in one of the themes.
- Views and columns do not follow the user to another device.
- Posting a hundred drafts sends a hundred requests. It can be stopped between two of them.
