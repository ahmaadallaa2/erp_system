# 0006. Purchase decisions: a small statistical engine in its own app

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader). He left the rules under "The proposal" to Claude on 2026-12-26 ("choose what fits")
Related: [API contract](../../frontend/docs/decision-api-contract.md) · [backtest results](../../backend/apps/purchase_decisions/backtest/RESULTS.md) · `backend/apps/purchase_decisions/`

## Context

- An owner says "I have this budget, what should I buy?", writes their own quantities first, sees a proposal with three scenarios, decides, and later sees what really happened. The pages are on `main`; `/api/purchases/decisions/` is not.
- The approved proposal (v2.1) allows forecasting only after the Week 11 gate, and does not mention purchase decisions. The supervisor has not confirmed this extension yet.
- The ERP stores no lead time, no minimum order and no cost on a sales line. Lead time and minimum order are therefore inputs of each decision, and profit is not measured.
- Demand is thin: from June to October 2026, a product that moved in a warehouse of `wethaq-syn-v1` had no sale there in 47 % of the months.

## Decision

### Scope and place

1. **The work starts now.** Its forecast is a simple statistical one that lives inside this feature. The Week 11 gate holds for every other forecast.
2. **New app `backend/apps/purchase_decisions/`**, inside the contribution boundary. Outside it only wiring is allowed: `INSTALLED_APPS`, and one include in `config/urls.py` before the one of purchases. No ERP model, service or role table changes.
3. **The engine is plain Python**: no Django import, no database, only the standard library. The API gives it numbers and stores what it returns.

### Answers to the open questions of the contract

1. The forecast reads 26 weeks of sales, up to the last complete day. With fewer than 8 weeks of history the reason is `little_history`. Without a sale in that time the system forecast is 0, and the owner may change it.
2. `unit_cost` is `Product.average_cost` on the day the decision is created, and stays fixed. A product with cost 0 is refused with 400.
3. Neither the owner's plan nor the edited quantities may go over the budget: 400 on `lines`.
4. Everything needs `purchases.invoice.create`. The creator may decide. Both people are saved.
5. No delete and no correction. The owner starts a new decision.
6. After a reject the basis of the outcome stays `nothing`. **A purchase made anyway makes that comparison weak**: the stock then includes goods that the expectation did not.

### Demand

- Demand is the quantity on posted sales invoice lines of the product from the warehouse. A transfer is not demand.
- **A day that ended with no stock is left out only when it also had no sale.** The day that sold the last unit stays. Leaving it out too would remove the sale itself: every product that sold in a showroom of the dataset (134 of 134) would get a forecast of 0, because a showroom often holds one unit.
- "8 weeks of history" counts the days since the first stock movement in the warehouse, without the days left out.

### Forecast and ranges

- **The level is the mean of 26 weeks.** The mean of 8 weeks, Croston (SBA) and TSB were compared with it on past periods of 28 and 56 days; none had a lower error.
- **1,000 courses of demand** are drawn for each product: each day has a sale with the chance seen in the past, of a size seen in the past. `low`, `expected` and `high` are the 10th, 50th and 90th percentile. A total is added up in each course first, and its percentiles are taken last.
- **All products share one level per course**, with a spread of 20 %. A season moves products together; without this, totals fell inside their range only 72 to 82 % of the time.
- An owner's forecast becomes the middle of the range. The spread keeps the pattern of the product's own sales.
- The seed comes from the decision id and the revision, and each product has its own stream. So after `recalculate` the ranges of unchanged products can move slightly. The API must therefore keep the `system_forecast` of the first revision.

### The proposal

1. **Every unit has a chance to be sold in the period**: the share of the 1,000 courses that need it after the order arrives. Units are bought from the most to the least likely, over all products, until the budget is spent or the chance falls below **30 %**. This does not follow `expected`, which is 0 for many slow products. 30 % is the highest limit that loses no more sales than a trader who orders again what was sold in the last period.
2. **A minimum order is all or nothing.** It is bought when its units have, on average, at least the same 30 % chance (reason `minimum_order`). Otherwise nothing is proposed (`minimum_too_large`): one wanted unit does not justify a box of 50.
3. **Whole units** are proposed.
4. **Two reasons are new in the contract**: `minimum_too_large`, and `rarely_sold` for a product with an empty shelf that hardly ever sells. In the backtest, with a quarter of the shelves empty at the start, one line in four has the second. Without them the page would say "Not stated".

### The record and the API

1. **The decision keeps what it was based on**: the stock, the cost and the daily sales of its first day. A later calculation reads the same past, whatever is posted or cancelled meanwhile. Every revision of the proposal is kept as the owner saw it.
2. **The owner's quantities come first, and the server enforces it.** Nothing is calculated before they are saved, so no reply can hold a proposal.
3. **Each step locks the decision.** A step that does not fit the status, or a `revision` that is not the latest, is answered with 409. The database refuses a decision that is half taken.
4. **The outcome is read from the ERP at each request** and not stored. A document posted late or cancelled then counts, at the price that the figures can still change after the period.
5. **The period ends within 26 weeks from today**: no further ahead than the forecast looks back.
6. **One fixed day for a server with frozen data.** The data of `wethaq_demo` ends on 2026-11-15; with the real date the last 26 weeks would hold about 80 % of the usual sales. The app reads `ANALYTICS_FIXED_TODAY` and `ANALYTICS_DEFAULT_TIMEZONE`, which Ask Wethaq already uses, so both always mean the same day. An outcome is then measured only when that day is moved past the period.
7. **Plain models, not `BaseModel`**, which would copy half a year of figures into `AuditLog` at each save. People, products and warehouses of a decision cannot be deleted from the database.

## Consequences

- The proposal ranks by the chance of a sale and not by profit, because the sale price is not an input. A product with a high margin gets no preference.
- **When money is short, it favours sales over full shelves.** With half the money a trader needs to repeat the last period, it loses 1 to 4 points less demand than that trader but leaves 0.3 to 2.2 more days without stock per product: slow products are the first to go. With all the money it loses the same or less (0 to 4 points) and buys less.
- Seasons are not modelled. Before a summer the forecast for air conditioners is too low, and after it too high. The owner can change the forecast.
- The ranges and the comparison with a trader were checked on synthetic data. They show that the engine does what it should, not what it is worth to a real company.
- The largest decision allowed, 50 products that sell every day over 26 weeks, takes about 7 seconds in plain Python; 50 usual products over 38 days take 1. The request waits for it.
- The backtest (about 8 minutes, no database) is run again when a rule or a constant of the engine changes. A test compares the constants with the report.
