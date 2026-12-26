# Purchase decisions: API contract

**Status: agreed and built (2026-12-26).** Backend: `backend/apps/purchase_decisions/`; why it works this way: [ADR-0006](../../docs/adr/0006-purchase-decisions.md). On a server without it the page says "not available yet".

The page answers one question: *"I have this budget. What should I buy?"* It saves a decision. It never creates a purchase invoice.

The types are in `src/pages/decisions/contract.ts`.

## Rules

1. **The browser calculates no business figure.** Forecasts, quantities, totals, budget left, scenarios and outcomes come from the server. A total shown while someone types is labelled as a preview.
2. **The owner's quantities come first.** Until they are saved, `proposal` and `scenarios` are `null` in every reply, and `recalculate` and `decide` answer 409. Seeing the proposal first would pull the owner's numbers towards it, and the comparison would mean nothing. The server enforces this, because hiding the proposal in the page would still send it to the browser. Once saved, the owner's quantities cannot change.
3. **A forecast is never certain.** Every forecast and scenario figure is a range: `{ "low", "expected", "high" }`.
4. **An outcome is not a proof.** It compares what was expected with what happened. It does not say that the decision caused it.
5. Company, branch and user come from the token. A warehouse outside the user's scope is refused. A decision belongs to the branch of its warehouse.
6. Amounts and quantities are decimal strings with up to two decimals. Days are decimal strings too, because an expected value may be a fraction. Dates are `YYYY-MM-DD`, moments are ISO 8601 in UTC.

## Access

Everything needs the existing `purchases.invoice.create`: CompanyAdmin, BranchManager, PurchaseManager and PurchaseUser. The person who created a decision may also take it; both names are saved. Possible later: `purchases.decision.view`, `.create` and `.decide`, so that one person prepares a decision and another takes it.

## Endpoints

| Method and path under `/api/purchases/decisions/` | Does | Answers |
|---|---|---|
| `GET /` | List, with `page`, `page_size`, `search` (number), `status`, `ordering` (`created_at`, `budget`) | `{ count, results: [Row] }` |
| `POST /` | Step 1: saves the inputs | 201, Decision |
| `GET /{id}/` | One decision | Decision |
| `POST /{id}/own-plan/` | Step 2: saves the owner's quantities, then makes the proposal | Decision |
| `POST /{id}/recalculate/` | Step 3: takes changed forecasts and makes the proposal and scenarios again | Decision |
| `POST /{id}/decide/` | Step 5: accept, edit or reject | Decision |
| `GET /{id}/outcome/` | Step 6: expected against actual | Outcome |

`own-plan` is separate because rule 2 needs a saved step between the inputs and the proposal. There is no delete and no correction: the owner starts a new decision.

## Status

`awaiting_own_plan` → `proposed` → `accepted`, `edited` or `rejected`. The last three are final. The list filter also takes `status=open` for the first two.

## Bodies

`POST /`

```json
{
  "warehouse": "uuid", "budget": "50000.00",
  "start_date": "2026-12-25", "end_date": "2027-01-31",
  "lines": [ { "product": "uuid", "lead_time_days": 7, "minimum_order": "10.00" } ]
}
```

Lead time and minimum order are inputs of the decision because the ERP does not store them. `minimum_order` may be `null`. 1 to 50 active products, each once, no services, each with an average cost above zero. The period starts today or later and ends within 26 weeks from today, which is as far back as the forecast reads.

`POST /{id}/own-plan/`: every line, zero included. The cost may not go over the budget.

```json
{ "lines": [ { "line": "uuid", "quantity": "20.00" } ] }
```

`POST /{id}/recalculate/`: only the changed lines. A forecast changed earlier stays. Sending the value of `system_forecast` gives the line back to the system. `revision` is the one the owner is looking at.

```json
{ "revision": 1, "forecasts": [ { "line": "uuid", "value": "60.00" } ] }
```

`POST /{id}/decide/`: `reason` is required for `edit` and `reject`; `lines` (every line) only with `edit`, within the budget.

```json
{ "revision": 1, "action": "edit", "reason": "…", "lines": [ { "line": "uuid", "quantity": "25.00" } ] }
```

## Decision

```json
{
  "id": "uuid", "number": "PD-00012", "status": "proposed",
  "created_at": "2026-12-25T09:00:00Z", "created_by": { "id": "uuid", "name": "…" },
  "warehouse": { "id": "uuid", "name": "…" },
  "budget": "50000.00", "start_date": "2026-12-25", "end_date": "2027-01-31",
  "lines": [ {
    "id": "uuid", "product": { "id": "uuid", "name": "…", "sku": "…", "unit": "…" },
    "lead_time_days": 7, "minimum_order": "10.00", "stock_now": "12.00", "unit_cost": "850.00"
  } ],
  "own_plan": {
    "saved_at": "…", "total": "17000.00", "budget_left": "33000.00",
    "lines": [ { "line": "uuid", "quantity": "20.00", "total": "17000.00" } ]
  },
  "proposal": {
    "revision": 1, "calculated_at": "…", "range_percent": 80,
    "budget_used": "25500.00", "budget_left": "24500.00",
    "lines": [ {
      "line": "uuid",
      "forecast": { "low": "31.00", "expected": "42.00", "high": "55.00" },
      "forecast_source": "system", "system_forecast": "42.00",
      "quantity": "30.00", "total": "25500.00", "reasons": [ "covers_forecast" ]
    } ]
  },
  "scenarios": [ {
    "key": "proposal",
    "days_out_of_stock": { "low": "0", "expected": "2", "high": "6" },
    "stock_left": { "low": "0.00", "expected": "0.00", "high": "11.00" },
    "cash_tied_up": { "low": "0.00", "expected": "0.00", "high": "9350.00" },
    "lines": [ { "line": "uuid", "quantity": "30.00", "days_out_of_stock": {}, "stock_left": {} } ]
  } ],
  "decision": {
    "action": "edit", "reason": "…", "decided_at": "…", "decided_by": { "id": "uuid", "name": "…" },
    "total": "21250.00", "budget_left": "28750.00",
    "lines": [ { "line": "uuid", "quantity": "25.00", "total": "21250.00" } ]
  }
}
```

- `own_plan`, `proposal`, `scenarios` and `decision` are `null` until they exist.
- `unit_cost` is the cost the server uses in every total: the average cost of the product today. It is fixed when the decision is created. The owner needs it for step 2, and it gives away nothing of the proposal.
- `forecast` is the expected demand in the period. `forecast_source` is `system` or `owner`; `system_forecast` stays, so the page can show both. After a change by the owner the server moves the range itself: the owner's number is its middle.
- Every revision is drawn again, so the range of a product that nobody changed can move by a unit or two.
- `range_percent`: how often the real figure should fall inside the range, for example 80. `null` when the server cannot say; the page then says only that it is an estimate.
- `reasons` is a closed list. The page holds the words in both languages.

| Reason | Meaning |
|---|---|
| `covers_forecast` | The quantity covers the expected demand that the stock does not |
| `minimum_order` | Beside it: raised to the minimum order |
| `budget_limited` | Less than wanted, or nothing, because the money goes first to what is more likely to be sold |
| `enough_stock` | Nothing: the stock is enough |
| `rarely_sold` | Nothing: the shelf is empty, but a sale in the period is unlikely (under 30 %) |
| `minimum_too_large` | Nothing: most of the minimum order would probably stay on the shelf |
| `arrives_too_late` | Nothing: it would arrive after the period |
| `little_history` | Beside any other: fewer than 8 weeks of past sales, so the estimate is less reliable |

- `scenarios` has three entries: `proposal`, `own` and `nothing`.

### The three measures

| Field | Meaning |
|---|---|
| `days_out_of_stock` | Days in the period with no stock left. The total adds the days of all products, so two products without stock for 3 days each make 6 |
| `stock_left` | Units left at the end of the period. The total is `null` when the products have different units |
| `cash_tied_up` | Cost value of the stock left at the end of the period, at `unit_cost` |

## List row

```json
{ "id": "uuid", "number": "PD-00012", "status": "edited", "budget": "50000.00", "warehouse_name": "…",
  "start_date": "…", "end_date": "…", "created_at": "…", "created_by_name": "…",
  "decided_at": "…", "decided_by_name": "…" }
```

## Outcome

```json
{
  "state": "not_due", "measure_on": "2027-02-01", "measured_at": null, "basis": "edited",
  "days_out_of_stock": { "expected": { "low": "0", "expected": "2", "high": "6" }, "actual": null, "position": null },
  "stock_left": { "expected": {}, "actual": null, "position": null },
  "cash_tied_up": { "expected": {}, "actual": null, "position": null },
  "lines": [ { "line": "uuid", "days_out_of_stock": {}, "stock_left": {} } ]
}
```

- `state`: `not_due` or `measured`. While `not_due`, every `actual` is `null` and the page says "not measured yet".
- `basis`: what the expectation belongs to. `proposal` after accept, `edited` after edit (the server works out the ranges of the edited quantities), `nothing` after reject. **A purchase made after a reject makes that comparison weak**: the stock then includes goods that the expectation did not.
- The actual figures are read from the ERP at each request, so a document that is posted late or cancelled is part of the answer. `measured_at` is the moment of the request.
- Nothing checks that the decided quantities were really bought.
- `position`: `below`, `within` or `above` the expected range. The server compares, not the page.
- 409 when nothing is decided yet.

## Errors

| Status | Meaning | Page |
|---|---|---|
| 400 | Wrong input, as DRF field errors (`budget`, `end_date`, `lines`, `reason`, `forecasts`) | Next to the field, or on top of the form |
| 403 | No permission | "No access" |
| 404 with a JSON `detail` | No such decision in the user's scope | "Not found" |
| 404 without one | The service does not exist on this server | "Not available yet" |
| 409 | The decision changed meanwhile (other `revision`, or already decided) | Reads it again and says so |

## Answers to the open questions (leader, 2026-12-26)

1. The forecast reads 26 weeks of sales. Fewer than 8 weeks give the reason `little_history`; without a sale the system forecast is 0 and the owner may change it.
2. `unit_cost` is the average cost of the product, fixed when the decision is created.
3. Neither the owner's plan nor the edited quantities may go over the budget (400 on `lines`).
4. Whoever creates a decision may also take it.
5. An open decision is neither deleted nor corrected.
6. A rejected decision has an outcome, with the basis `nothing` and the weakness named above.
