# Architecture Decision Records

One file per decision: `0001-short-title.md`.

Template:

```
# NNNN. Title
Date: YYYY-MM-DD
Status: Proposed | Accepted | Superseded by NNNN

## Context
## Decision
## Consequences
```

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-local-llm-model.md) | Local LLM model for Arabic on CPU | Accepted (default `qwen3:8b`; final pick after the Week 4 bake-off) |
| [0002](0002-chart-library.md) | Chart library and visualization spec (RTL) | Accepted · library replaced by ADR-0013 |
| [0003](0003-structured-output.md) | Structured-output method for the LLM plan | Accepted · Amendment 1 accepted (2026-12-04) |
| [0004](0004-trace-storage.md) | Trace storage and retention | Accepted · corrected, Amendment 1 accepted (2026-12-04) |
| [0005](0005-welcome-page-3d.md) | 3D on the public pages (`three`, used directly) | Superseded by ADR-0021 |
| [0006](0006-purchase-decisions.md) | Purchase decisions: a small statistical engine in its own app | Accepted |
| [0007](0007-complete-erp-beside-the-evaluation.md) | The ERP grows beside the evaluation of Ask Wethaq | Accepted |
| [0008](0008-vat-and-discounts.md) | VAT and discounts on invoices | Accepted |
| [0009](0009-returns.md) | Returns of invoices | Accepted |
| [0010](0010-zatca-e-invoicing.md) | E-invoicing with ZATCA | Accepted; not yet tried against ZATCA |
| [0011](0011-quotations-and-purchase-orders.md) | Quotations and purchase orders | Accepted |
| [0012](0012-import-from-excel.md) | Import from Excel | Accepted |
| [0013](0013-live-dashboard.md) | A live dashboard: our own charts, GSAP, and 3D behind sign-in | Accepted |
| [0014](0014-owners-and-profit.md) | Owners, shares and dividing the profit | Accepted |
| [0015](0015-payroll-and-advances.md) | Employees, advances and the monthly payroll | Accepted |
| [0016](0016-files-and-pictures.md) | Files on documents, the logo and product pictures | Accepted |
| [0017](0017-activity-notifications-and-passwords.md) | The activity log, notifications, and a forgotten password | Accepted |
| [0018](0018-dark-theme-and-list-tools.md) | The dark theme, and the tools of a list | Accepted · amended by ADR-0022 |
| [0019](0019-system-administration.md) | System administration in the web app, and no Django admin | Accepted |
| [0020](0020-currency-of-a-company.md) | The currency belongs to a company | Accepted |
| [0021](0021-public-page-one-thread.md) | The public page: one thread, moved by the scrollbar | Accepted |
| [0022](0022-one-identity.md) | One identity, before and after signing in (dark by default, gold for the action) | Accepted |
| [0023](0023-locks-of-documents.md) | A document is locked before its status is checked | Accepted |
| [0024](0024-profit-from-the-cost-of-the-sale.md) | The profit of a sale uses the cost that the sale had | Accepted |
| [0025](0025-units-and-prices.md) | A line keeps the unit it was written in, and counts in the unit of the product | Accepted |
| [0026](0026-serial-numbers-and-batches.md) | Posting the stock document is what moves a serial number or a batch; a step once a day without a scheduler | Accepted |
| [0027](0027-cost-centers.md) | A cost center is on the journal line, and a document gives its own to the whole entry | Accepted |
