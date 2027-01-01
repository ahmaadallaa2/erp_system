# Wethaq frontend

React 19 + TypeScript + Vite UI for Wethaq (وثاق). The code is the design ([ADR-0013](../docs/adr/0013-live-dashboard.md)). Arabic (RTL) is the default; English (LTR) is a toggle in the top bar.

**Status:** every page reads the backend. On a server without Ask Wethaq or [purchase decisions](#purchase-decisions) their pages say "not available yet".

## Run

From `frontend/`:

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
```

Pages are designed for desktop (1440 px wide). On narrow screens the menu opens from a button, and the record tables become cards.

## Run with the backend

Sign-in and the Sales list need the backend running, `http://localhost:5173` allowed in its `CORS_ALLOWED_ORIGINS` (the default), and a user with some data. The steps are in [docs/run-with-backend.md](docs/run-with-backend.md).

## Pages

| Route | Page | Data | Source |
|---|---|---|---|
| `/welcome` | What Wethaq is, for a visitor: one thread through seven scenes ([ADR-0021](../docs/adr/0021-public-page-one-thread.md)) | None | `src/pages/landing/` |
| `/login` | Sign in | **Backend** (`POST /api/auth/login/`) | `src/pages/login/` |
| `/` | Dashboard | **Backend** (`GET /api/dashboard/` and its five views) | `src/pages/dashboard/` |
| `/ask` | Ask Wethaq (conversational analytics) | `POST /api/analytics/ask/` | `src/pages/ask-wethaq/` |
| `/sales`, `/sales/new`, `/sales/:id`, `/sales/:id/edit` | Sales invoices: list, create, edit a draft, post, cancel, delete a draft | **Backend** | `src/pages/sales/` + shared `src/pages/invoices/` |
| `/purchases` and the same three | Purchase invoices | **Backend** | `src/pages/purchases/` + shared `src/pages/invoices/` |
| `/decisions`, `/decisions/new`, `/decisions/:id` | Purchase decisions: "I have this budget. What should I buy?" | `/api/purchases/decisions/` | `src/pages/decisions/` |
| `/inventory` | Inventory (balances, stock documents) | Backend | `src/pages/inventory/` |
| `/inventory/transactions/new`, `/:id`, `/:id/edit` | Receipt, issue and transfer | Backend | `src/pages/stock/` |
| `/transfers`, `/transfers/new`, `/transfers/:id` | Transfer requests: a sales user asks, the keeper of the warehouse decides | Backend | `src/pages/transfers/` |
| `/expenses`, `/expenses/new`, `/expenses/:id` | Expenses: rent, salaries and the like | Backend | `src/pages/expenses/` |
| `/journal/new`, `/journal/:id/edit` | Writes a manual journal entry | Backend | `src/pages/journal/EntryFormPage.tsx` |
| `/stock-counts`, `/stock-counts/:id` | Stock counts: what a warehouse really holds, and posting the differences | Backend | `src/pages/counts/` |
| `/partners/:id/statement` | Statement of a customer or a supplier, and its print sheet | Backend | `src/pages/statement/` |
| `/partners/:id/bought` | What a customer bought, with the last price and date | Backend | `src/pages/partners/BoughtPage.tsx` |
| `/stock-reports` | Age of the stock, goods that do not sell, over the maximum, stock on a past day, and balances that are not the sum of their movements | Backend | `src/pages/stock-reports/` |
| `/serials` | Serial numbers and batches: where each one is, when it expires, what moved it, and numbers for stock that has none | Backend | `src/pages/serials/`; on documents `src/components/documents/LotsField.tsx` |
| `/labels` | Barcode labels, drawn and printed by the browser (Code 128, `src/lib/barcode.ts`) | Backend | `src/pages/labels/` |
| `/ageing` | Unpaid invoices by partner and age | Backend | `src/pages/statement/AgeingPage.tsx` |
| `/reps` | Sales reps, their targets with what was achieved, and what each collected | Backend | `src/pages/reps/` |
| `/prices` | Price levels, their prices, prices of one customer, changing many at once with a preview, and the history | Backend | `src/pages/prices/` |
| `/profit` | Profit of sales by product, invoice, customer, rep…, compared with the ledger, and the lines sold at or below cost | Backend | `src/pages/profit/` |
| `/vat` | The figures of the VAT return | Backend | `src/pages/vat/` |
| `/orders`, `/orders/new`, `/orders/:id`, `/orders/:id/edit` | Quotations (`?kind=sales`) and purchase orders (`?kind=purchases`), and making their invoices | Backend | `src/pages/orders/` |
| `/returns`, `/returns/new`, `/returns/:id` | Returns of sales and of purchases, opened from the invoice | Backend | `src/pages/returns/` |
| `/e-invoices` | What was issued to ZATCA, what waits and what was refused | Backend | `src/pages/zatca/` |
| `/payroll`, `/payroll/:id` | Salaries of the month by branch, and one payroll from the draft to the payment, with payslips | Backend | `src/pages/payroll/` |
| `/advances`, `/advances/:id` | Advances: asked, approved, paid and paid back | Backend | `src/pages/payroll/` |
| `/employees`, `/employees/:id` | Employees, their salaries by month, advances and payslips | Backend | `src/pages/payroll/` |
| `/owners`, `/owners/:id` | Owners, their shares, what each paid and has coming, and the statement of one with its print sheet | Backend | `src/pages/owners/` |
| `/owners/movements`, `/new`, `/:id`, `/:id/edit` | Capital, deposits and withdrawals of the owners, with approval | Backend | `src/pages/owners/` |
| `/owners/distributions`, `/new`, `/:id`, `/:id/edit` | Dividing the profit of a period, with approval | Backend | `src/pages/owners/` |
| `/ask/documents` | Questions about uploaded contracts and price lists, answered by the existing `ai_assistant` app, with the source passages. **Not in the graduation scope.** Without its model the page shows the passages with the words of the question | `/api/ai-assistant/documents/` | `src/pages/documents/` |
| `/forgot-password`, `/reset-password` | Asks for the link that sets a new password, and the page of that link | Backend | `src/pages/login/` |
| `/activity` | Who changed what, with filters. The same lines are under each document (`components/documents/History.tsx`) | Backend | `src/pages/activity/` |
| `/import` | Imports products, partners and opening stock from Excel, after a check | Backend | `src/pages/import/` |
| `/closing` | The day up to which the books are closed | Backend | `src/pages/closing/` |
| `/payments`, `/payments/new`, `/:id`, `/:id/edit` | Receipts and payments, with allocation to invoices | Backend | `src/pages/payments/` |
| `/partners` | Customers and suppliers: list, create, edit, delete | Backend | `src/pages/partners/` |
| `/products` | Products and units: list, create, edit, delete | Backend | `src/pages/products/` |
| `/warehouses` | Warehouses: list, create, edit, delete | Backend | `src/pages/warehouses/` |
| `/cost-centers` | What each cost center earned and cost, and the tree of centers | Backend | `src/pages/cost-centers/`; on documents `src/components/documents/CenterField.tsx` |
| `/journal`, `/journal/:id` | Journal entries, read only, linked to their document | Backend | `src/pages/journal/` |
| `/accounts` | Chart of accounts, read only | Backend | `src/pages/accounts/` |
| `/profile` | The signed-in user: roles, own name and phone, password, light or dark | Backend | `src/pages/profile/` |
| `/settings/users`, `/branches`, `/company`, `/categories` | Users and roles, branches, company details, product categories | Backend | `src/pages/settings/` |
| `/accounting` | Accounting reports (trial balance, income statement, balance sheet, general ledger) | Backend | `src/pages/accounting/` |

Sales and Purchases are one component (`InvoiceListPage`) driven by a small config; only the words and data differ.

The menu is `src/components/nav.ts`: modules (Sales, Inventory, Accounting…) that open to show their pages. Each link has an address of its own (`/payments?type=inbound`, `/accounting?report=income`), so a page with tabs keeps its tab in the address and the menu marks the right link. The same page may be in more than one module. A module with one page for this user is a plain link. The whole menu narrows to a strip of icons, where a module opens its pages beside it. The module of the open page opens by itself and closes again when the user leaves it; a module they opened stays open. `src/lib/menu.ts` remembers that and the strip in the browser (`localStorage["wethaq.menu"]`). An address without a page shows "Page not found", and a visitor goes to `/welcome`.

A new document starts on the day of the server and the accounting reports in its month (`serverDay` in `src/pages/dashboard/viewsApi.ts`, from the last reply of the dashboard). On a frozen dataset (`ANALYTICS_FIXED_TODAY`) this is not the day of the computer.

A page that not everyone opens is downloaded when it is first opened (`later` in `src/App.tsx`). Use it for new pages, so the first download does not grow.

`src/lib/access.ts` says which permissions open each page. A page checks the same permissions, and so does every button.

## Shared parts of the record pages

In `src/components/ui/`. Use them for a new page instead of writing the same thing again.

| Part | Use |
|---|---|
| `PageShell` | menu, top bar, skip link, page title |
| `DataTable` + `useList.ts` | a list with search, pages, and its loading, empty, no-result, error and no-access states; cards on a phone. The user chooses its columns: `extra: true` on a column means hidden until chosen |
| `filters.ts` | `useFilter`, `useRange` and `useSort` keep the filters and the order of a list in the address. Use them instead of `useState`: Back, a link and `SavedViews` depend on it |
| `bulk.tsx` | several rows at once. `draftBulk` gives a list of drafts "Post" and "Delete" |
| `usePopover.ts` | a panel under a button |
| `exports.tsx` | Excel and print. A `DataTable` with `every` (from `useList.ts`) has both buttons, with all rows the filters leave (a file has every column, paper those on the page); `ReportTools` gives them to a page of plain tables. `out` replaces a cell of more than one value |
| `form.tsx` | `useForm` (values, one message per field, the server's answer next to its field) and the fields |
| `RecordDialog`, `DeleteDialog`, `ConfirmDialog` | the form of one record, deleting it, and any question before a step that cannot be taken back |
| `Toast` | "Saved" after an action |
| `Picker` | one record from a long list, searched on the server |

`src/components/documents/` holds what invoices, payments and stock documents share: the partner and product pickers, the line editor, the saved lines, and `saveDocument`. `prices.ts` has the suggested price of a line, the products of the lines (units, cost) and whether this user may change a price. A line shows what was typed: use `asWritten`, not `quantity` and `unit_price`. `RepField.tsx` is the sales rep of a document. It is there only when the company has reps. The API saves a document in several calls (the header, then each line), so `saveDocument` remembers what the server already has: after a refused line the next save sends only the rest. The total shown while typing is counted in cents with the server's rounding; the saved total always comes from the API.



- A cost is `null` for a user who may not see it. Leave the field out then: never show it as zero, and never send it back.
- Numbers are typed and sent as decimal text (`src/lib/decimal.ts`), never as floats; Arabic digits work.
- The backend answers some rules in English and some in Arabic. `src/lib/serverText.ts` turns the known ones into dictionary keys. Add a pattern there when a page can meet a new one. Figures the message carries are caught by the pattern and shown (`{1}`, `{2}`).
- Short lists that forms choose from (branches, warehouses, units, categories, accounts) come from `src/lib/refData.ts`. Call `forget()` after changing one.

## Tests

`npm test` runs `tests/` with Vitest, in CI too. They cover what a page cannot show to be right: amounts as cents, the Excel file, the renewal of the token, the filters in the address, posting several drafts, and the menu of a role. They also check the whole code: both languages have the same texts, every text that is asked for exists, and no colour is written outside `tokens.css`.

## Layout

```text
frontend/
├── index.html
├── vite.config.ts        dev server on port 5173
├── shared/               design tokens and base CSS (used by the React app), logo lockups
├── src/
│   ├── main.tsx, App.tsx routes
│   ├── components/       shared: Sidebar, PageTopbar, Select, TabList, Money, Icon; ui/ for the record pages;
│   │                     charts/ for every chart
│   ├── lib/              i18n (dict.ts, i18n.tsx), session, routes, format, types
│   ├── styles/           dashboard.css (app shell and shared layout)
│   └── pages/            one folder per page, each with its own data file
└── docs/                 notes
```

## Conventions

- **Design tokens.** Colours, sizes and fonts live in `shared/css/tokens.css`. Do not put hex values in page CSS; add the token first.
- **Fonts.** IBM Plex Sans and IBM Plex Sans Arabic ship with the app (`@fontsource` packages, OFL), loaded in `shared/css/fonts.css` for weights 400 to 700. Use one of those weights; another one would be synthesised by the browser.
- **Text.** Every user-facing string is in `src/lib/dict.ts` (`DICT.ar` and `DICT.en`, `{var}` interpolation), read with `useI18n()`. Add a key to both languages.
- **RTL.** Use logical CSS properties (`inline-start`, `padding-inline`, `inset-inline-end`), not left/right.
- **Currency.** Amounts are shown as ر.س in Arabic and SAR in English, through `Money`.
- **Shared page CSS.** `src/pages/invoices/invoices.css` and `src/pages/inventory/inventory.css` hold the KPI strip, tabs, filters, tables and state cards that Sales, Purchases, Inventory and Accounting reuse. Check them before writing new CSS.
- **Accessibility.** Each page has a skip link, one `h1`, a live region that announces results, and a visible focus ring. Tabs use `TabList` (tab pattern with arrow keys); filters use `Select` (listbox with Escape, arrows, type-ahead).
- **TypeScript is strict** (`noUnusedLocals`, `noUnusedParameters`).

## The public page

`src/pages/landing/` at `/welcome` ([ADR-0021](../docs/adr/0021-public-page-one-thread.md)). One thread runs through the page and the scrollbar moves it.

**Where "احجز عرضًا" leads:** `VITE_DEMO_URL` in `.env`, and nowhere else. Empty, it leads to the end of the page.

| Screens of scrolling | Scene |
|---|---|
| before | The seal shows the mark and breaks into the thread (3 s; any key, a scroll or the button skips it) |
| 0 to 1.3 | Hero: four pages of the product, bound by the thread |
| 1.3 to 4.3 | Papers, chats and sheets drift; the thread ties them in a row |
| 4.3 to 9.1 | One deal: quotation, invoice, stock, receipt. Each page is put together when the thread arrives |
| 9.1 to 13.1 | A question, and the thread becomes the line of the answer |
| 13.1 to 16.7 | The dashboard, six courses of demand after today, and the purchase decision |
| 16.7 to 18.6 | The knot, and the seal, which is the button |

| File | Holds |
|---|---|
| `LandingPage.tsx`, `landing.css` | The words, as HTML. `data-show="in, out"` in screens; `data-anchor` ties a word to a point of the scene. The only file that knows React |
| `film.ts` | `mountFilm`: starts and ends the stage, and what the visitor can do. For each frame: `glide.ts` moves on, the timeline gets its time, the stage draws |
| `glide.ts` | Where the film is. The scrollbar sets the goal, a spring follows it, and between two scenes the film goes on to the next `RESTS` of `timeline.ts` |
| `timeline.ts` | One timeline. Its unit is one screen; it moves the numbers of `State` and nothing else |
| `content.ts` | The length of the film and the figures |
| `stage/composition.ts` | The shapes of the thread, the papers, the pages and the stops of the camera, for a computer and for a phone |
| `stage/spline.ts`, `pluck.ts` | The thread, and how a touch travels along it |
| `stage/thread.ts`, `sheets.ts`, `extras.ts`, `seal.ts`, `finish.ts` | The shaders |

- Never split a text into letters: Arabic letters are joined. Lines are lit, words come one by one.
- `?skip` starts at the hero, `?flat` shows the page without 3D. In development `scene3d`, `glide` and `scroller` are on `window`: `scroller.jump(8.7)` shows one place of the page.
- Give a movement the ease `none` or a sine. The film itself starts and stops softly, and a shape of the thread has a soft start and end of its own: a sharper ease on top keeps the scene still and then throws it across the screen.
- A change of a scene in `timeline.ts` moves its `RESTS` and its `data-show` too.
- A device that cannot keep 48 frames a second gets fewer pixels, step by step, as long as that helps. Nothing is drawn in a hidden tab. The frame rate on a real phone was not measured yet.

**Where the figures come from.** All of them are from the synthetic dataset `wethaq-syn-v1`, company A, read on a private copy with the code of the ERP.

- The deal: one quotation, invoice, stock issue and receipt of SAR 47,128.90, made through the API.
- The question: sales of the Riyadh branch by month. August 2026, 705,312.95, is 29.9 % less than July, 1,006,429.90. Air conditioning went from 379,877 to 178,497, which is 66.9 % of the fall. **The answer was written by hand from these figures. It is not a recorded reply of the model.**
- After today: units of one air conditioner sold in 16 weeks, and six of the 1,000 courses of demand that the engine of purchase decisions drew for the next six weeks (at 10, 26, 42, 58, 74 and 90 % of the range).
- The papers of the third scene are drawn for this page and belong to nobody.
- `assets/ui/` are captures of the app in its dark theme. The menu, the buttons and the filters are left out, and on the phone some rows and columns. No figure was changed.

## Login pages

`src/pages/login/` ([ADR-0021](../docs/adr/0021-public-page-one-thread.md)): signing in, a forgotten password and a new one, beside the seal and the thread of the public page. `PublicStage` is their layout route, so the scene stays while a visitor goes from one to the other.

| File | Holds |
|---|---|
| `PublicStage.tsx`, `stage.css` | What these pages share: the bar, the night ground, the canvas. The only file that knows both React and the scene. A page talks to it with `useStage` |
| `gate.ts` | `mountGate`: the scene, from the parts in `landing/stage/`. `busy`, `refuse` and `accept` say what the server does |
| `parts.tsx`, `login.css` | The fields, the button and the alert |

- The form is ready before the scene and works without it. The scene adds no time to signing in.
- The gold button and the bar are those of the public page. The fields are for a dark ground: use the `-on-dark` tokens there.
- The app has a dark theme, which is the default, and a light one ([ADR-0022](../docs/adr/0022-one-identity.md)). Never write a colour in a component: `--color-surface` for what lies on the sheet, `--color-brand-gold` for the one action of a page (`.btn--primary`), `--color-here` for the open tab, the field in use and a chosen option, `--color-green` for good news and links.
- Without WebGL2 a picture of the seal stands in place of the scene. With reduced motion it is one still frame.
- The drawing stops in a hidden tab, and after 30 seconds without a pointer or a key.

## Dashboard

`src/pages/dashboard/`: five views as tabs (Overview, Sales, Purchases, Inventory, Finance) under one filter bar.

| File | Holds |
|---|---|
| `filters.ts` | The tab, the period and the branch, read from and written to the address (`tab`, `period`, `from`, `to`, `branch`), and which tabs the user's permissions allow |
| `viewsApi.ts` | The replies of `GET /api/dashboard/<view>/` |
| `views/` | One file per view. Each asks once; its cards share the reply |
| `components/Card.tsx` | A card with its own loading, empty, error and no-access state, and the table view |
| `stage/YearStage.tsx` | The top of overview, sales and purchases, on ink: the main figure, its days in 3D or as a calendar, and the figures under it |
| `stage/calendar.ts` | Where each day stands: one row, a row for each month, or a row for each day of the week |
| `stage/Field.tsx`, `yearField.ts` | The canvas with its words and keys, and the three.js side behind `mountField` ([ADR-0013](../docs/adr/0013-live-dashboard.md)) |
| `components/AskBar.tsx` | A question under the figures; it goes to Ask Wethaq |
| `components/TrendCard.tsx`, `RankCard.tsx`, `KpiBand.tsx` | Figures by month, ranked rows, and the figures at the top |

- The page calculates no business figure: totals, shares, averages and changes come from the server. It only works out bar lengths and shortens numbers on a chart. The exact figure is in the tooltip and the table.
- The overview starts with the figure that matters most to this user. Who reads neither sales nor purchases starts with the plain figures. The newest drafts are in the list of the newest invoices.
- Signing in draws the ink of the login page back until it is the menu (`src/lib/arrival.ts`, `src/styles/arrival.css`): once, half a second, no 3D, and not with reduced motion.
- The field reads `GET /api/dashboard/days/` (400 days at most). A longer period, or a server without it, stands by month. Without WebGL2 there are plain columns and `three` is not downloaded.
- A day, month, customer or supplier opens its invoice list, filtered (`/sales?tab=posted&party=…&from=…&to=…`). With a branch chosen there is no such link, because those lists have no branch filter.
- The follow-up list and the latest invoices are of today, so the filters do not change them.
- The server's `notes` codes become the sentences under a card (`dv.note.*`).

## Charts

`src/components/charts/`, used by the dashboard and by Ask Wethaq ([ADR-0002](../docs/adr/0002-chart-library.md)).

| File | Holds |
|---|---|
| `Chart.tsx`, `Plot.tsx`, `curves.ts` | The five marks of `ChartView`. `Plot.tsx` is our own SVG, moved by GSAP and loaded with the first chart ([ADR-0013](../docs/adr/0013-live-dashboard.md)) |
| `ChartTable.tsx` | The table behind every chart |
| `RankList.tsx`, `Sparkline.tsx`, `DeltaPill.tsx` | Ranked rows, the small line beside a figure, and a change with its direction in words |
| `format.ts` | Prints the decimal text of the server without rounding; short numbers for axes |

- Colours are the tones `main`, `compare` and `strong`, never a value. Only the main line has an area under it, so the lines differ without colour too.
- React draws what stands still and `paint` writes what moves, so a frame never passes through React. New figures move on from the old ones. With reduced motion they are there at once.
- A chart takes the focus once; the arrow keys then read its points. A month that is not whole is dashed or hatched, with a `*`.

## Menu, top bar and quick search

- The menu stands on the ink frame. The mark of the open page slides from the one before (`src/lib/useSlidingMark.ts`), as the line under a chosen tab does.
- **Quick search** (`src/components/palette/`), with Ctrl K, or ⌘ K on a Mac: pages, new documents, partners, products and invoices, or a question for Ask Wethaq. It shows only what the permissions of the user open. Add a new document type to `NEW` in `Palette.tsx`; a new page comes from the menu by itself.
- Every page except login and the dashboard is downloaded when it is first opened (`later` in `src/App.tsx`). Its CSS comes with it, so a class that two pages use belongs in a shared file.
- A page that breaks while it is drawn shows `ErrorPage`, with a way to load it again.

## Ask Wethaq

`src/pages/ask-wethaq/`, built against [docs/ask-api-contract.md](docs/ask-api-contract.md).

| File | Holds |
|---|---|
| `contract.ts` | The reply of the API, as agreed |
| `mapper.ts` | The only reader of that reply: turns it into the view model of `types.ts`. It calculates nothing |
| `api.ts` | The request: conversation, chosen match, Stop, the 130 s limit, and what each HTTP status means |
| `format.ts` | The words for tools, measures and parameters |
| `components/VizRenderer.tsx` | Chooses figures, chart or table by the `mark` of the server. The drawing is in `src/components/charts/` |
| `fixtures.ts` | Sample replies for the development preview |

- The card opens on ink with the answer: the main figure, or the first name of a ranking when the question asks for a name (`leadsWithFirst` in `mapper.ts`). That name and its bar are gold, the only gold on the card.
- Every answer shows its measure, grouping, period, scope and filters in one line under the figure, and copies and exports them with it. What the server did not say shows as "not stated".
- An answer keeps the language and direction of its question, also on a page in the other language (`LangScope` in `src/lib/i18n.tsx`).
- Bars lie down above 8 categories, or when the names do not fit under them.
- Samples, in development only: `/ask?preview=` with `kpi`, `bar`, `ranked`, `line`, `negative`, `table`, `empty`, `clarification`, `period`, `not_available`, `refused`, `permission`, `failed`, `unavailable`, `loading` or `slow`.

## Purchase decisions

`src/pages/decisions/`, built against [docs/decision-api-contract.md](docs/decision-api-contract.md).

- Six steps: inputs, the owner's own quantities, the proposal, three options side by side, the decision, the outcome. `DecisionPage` shows them by the status of the decision.
- The owner enters their quantities before the proposal exists. The server must not send it earlier; the page also hides one that comes too early.
- Every estimate shows its range (`Estimate` in `components/parts.tsx`). The page calculates one thing only, the cost while someone types, and labels it as a preview.
- In the comparison and the outcome a bar draws each range too, on one scale per row. All options look the same, because the page does not say which is best; the gold mark is what really happened.
- Products of different units have no total of stock left. The page says so, before and after the measurement.
- The period starts on the day of the server (`serverDay`), which on a frozen dataset is not the day of the computer.
- After a changed forecast the old figures fade, and nobody can decide until the server has calculated again.
- It never creates a purchase invoice.
- It opens with `purchases.invoice.create`, the permission the backend asks for: `NEEDS` in `src/lib/access.ts`.
- A 404 without a JSON message means the service is not there; with one, the decision is not.
- Samples, in development only: `/decisions?preview=list`, `/decisions/new?preview=form`, and `/decisions/sample?preview=` with `awaiting`, `proposed`, `accepted`, `edited`, `rejected` or `measured`.

## Printing

"Print" on an invoice puts `PrintInvoice` on the page only while the print dialog is open; `print.css` hides everything else on paper. The sheet is not a tax invoice: the ERP has no VAT. Tax number and commercial record print only for the roles that read the company details.

## Backend calls

All calls go through `src/lib/api.ts` (`api.get`, `post`, `patch`, `del`), which adds the bearer token. The token lives an hour: an expired one is renewed once with the refresh token and the call is repeated. Only when that is refused is the session cleared and the user sent to `/login`. The permissions are read again (`/auth/me/`) each time the app opens. Large lists are read one page at a time with `apiPage` (`src/lib/paged.ts`): the server searches, filters, sorts and counts, so a page never loads a whole list.

Sales and Purchases are one page component and one module, `src/pages/invoices/lib/invoicesApi.ts`; `{kind}` is `sales` or `purchases`:

| Endpoint | Used for |
|---|---|
| `GET /api/{kind}/invoices/?page=…` | one page of the list, with `status`, `search`, `customer` or `supplier`, `date_from`, `date_to` and `ordering` |
| `GET /api/{kind}/invoices/summary/` | the figures above the table (no filters) and the tab counts (with the filters) |
| `GET /api/partners/partners/customers/` or `suppliers/` | the names in the filter |
| `POST /api/{kind}/invoices/{id}/post/` | the Post button; a refused post keeps the draft and says why. After a post the page and the figures are read again |

Inventory (`src/pages/inventory/inventoryApi.ts`) loads `GET /api/inventory/stock-balances/`, `products/`, `units/` and `warehouses/` together; a balance row is one product in one warehouse, valued at the product's average cost. The movements tab reads `stock-transactions/?page=…` when it is opened, for the roles that may read it.

Accounting (`src/pages/accounting/accountingApi.ts`) loads the four reports of the chosen month (`reports/trial-balance|income-statement|balance-sheet|general-ledger/` with `start_date` and `end_date`) together. The Period filter lists the current month and the 11 before it; the balance sheet is as of the month's last day. Account and partner names come from the API (one name, shown in both languages), and the ledger filters are built from the rows returned. The pages use `useRemote` (`src/lib/useRemote.ts`) for the loading, ready and error states.

## Sample data and preview states

No page shows sample data as if it were real. Add a query string to force a state while developing (production builds ignore it):

| Query | Shows |
|---|---|
| `?preview=loading` | loading skeleton |
| `?preview=empty` | empty state |
| `?preview=error` | error state with retry |
| `?preview=unbalanced` | (Accounting only) a trial balance that does not balance |

## System administration

`src/pages/system/`: companies, who runs them, their currency, financial years, numbering and the API reference ([ADR-0019](../docs/adr/0019-system-administration.md)). Only the permission `core.system.manage` opens it. A system admin without a company lands on it, and sees this page and the profile only (`worksWithoutCompany` in `src/lib/access.ts`).

## Session

Pages read the session that the login page writes to `localStorage["wethaq.auth"]` (or `sessionStorage`), as `{ "access": "...", "user": { ... } }`. Without one, `/` opens `/welcome` and every other page sends the user to `/login` (`LOGIN_URL` in `src/lib/config.ts`). Signing out, and a session that ends while the app is open, also lead to `/login`. The sign-in page is `src/pages/login/LoginPage.tsx`, which calls `POST {API_BASE}/auth/login/` (`VITE_API_BASE`; in development it defaults to `http://localhost:9000/api`, a production build must set it and it must be `https://` unless it points at localhost). Sign out is the button in the sidebar's user card; it clears the session and the saved Ask Wethaq conversation. A JWT whose `exp` has passed counts as signed out. For local testing you can create a demo session in the browser console:

```js
localStorage.setItem("wethaq.auth", JSON.stringify({ access: "demo-local-token", user: { email: "demo@example.test", name: "Demo" } }));
```

Language is stored in `localStorage["wethaq.lang"]`.

## Not done yet

- **Dashboard.** The finance dashboard shows unpaid amounts by the age of the invoice, not by its due date. The page "Ageing of debts" goes by the due date. The profit of each product is on the page "Sales profit". The invoice lists have no branch filter.
- Live updates (polling).
- **Mobile layouts** of the accounting reports: their tables scroll sideways.
