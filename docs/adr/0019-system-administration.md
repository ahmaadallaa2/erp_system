# 0019. System administration in the web app, and no Django admin

Date: 2026-12-28
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0014](0014-owners-and-profit.md), [ADR-0017](0017-activity-notifications-and-passwords.md)

## Context

The backend had 21 screens of the Django admin, with a theme of its own (Unfold). Most of them did again what the web app does: invoices, payments, journal entries, stock, partners, products. Two ways to write the same document are two sets of rules to keep equal. A few things could be done there only:

- add a company, and change its name, tax number and commercial record;
- make a system admin;
- financial years, whose closing stops posting;
- the counters behind the document numbers;
- the currency;
- the reorder point of a product in one warehouse, which the dashboard and Ask Wethaq read for low stock.

The leader decided that these get a page in the web app, and that the admin site goes.

## Decision

1. The page **System administration** (`/system`) and the API `/api/system/` are for system admins only: the permission `core.system.manage`, which no role of a company has. It is the one permission that works without a company.
2. A company is added with its first branch and its first company admin, in one transaction. It gets its chart of accounts as before. There is no delete: documents and entries belong to a company.
3. A system admin sees the details of a company, its admins, its financial years and its numbering. The page shows no document and no figure of a company.
4. The next number of invoices, receipts and payments can be **raised** in each branch, for a company that goes on from another system. A lower number is refused, because a document may have it. Prefixes are not changed.
5. The currency is one of SAR, EGP, AED and USD (two decimals, as every amount). The server sends it with the user, and every page and Ask Wethaq show that one. It is a name: nothing is converted. The default is now SAR, which the pages always showed.
6. Other fields of `SystemSetting` (maintenance mode, registration, a VAT rate, a session time) are read by no code, so the page does not offer them.
7. The reorder point of a warehouse is set in the inventory list, by whoever may edit products.
8. The **first** system admin comes from the command line: `python manage.py createsuperuser`. The others are added on the page. Nobody can close their own account or take the administration away from it, so one is always left.
9. The API reference stays. In production a system admin opens it with a signed link that works for an hour. Before, it needed the session of the admin site.
10. Changes made here are in the activity log of the company they are about.

## Consequences

- `django.contrib.admin`, `django.contrib.messages`, `django-unfold` and about 2,000 lines are gone. No page of the backend asks for a password any more: signing in is `POST /api/auth/login/` only.
- The table `django_admin_log` of an existing database stays, with its rows. Its foreign keys are dropped (migration `core.0009`), because they would stop removing a user and emptying a test database.
- Data that no page can change is changed with `python manage.py shell` on the server, by someone who may do that.
- A journal of a kind of its own cannot be added. The system makes the ones it posts to.

## Alternatives considered

- **Keep a small admin site for setup.** Less work, but a second design, a second sign-in and rules of its own.
- **Edit the database directly.** It passes by the checks, the permissions and the activity log. A posted document changed that way leaves the books unbalanced.
