# Posting / Cancel Side-Effects Matrix

| Document | Post effects | Cancel effects | Status |
| --- | --- | --- | --- |
| Sales invoice | Stock OUT (non-service), AR + revenue + COGS journals, status posted | Reverse stock, reverse JE, release allocations, cancelled | Implemented |
| Purchase invoice | Stock IN, AP + inventory journals, cost absorbs shipping/clearance | Reverse stock + JE, release allocations | Implemented |
| Stock transaction | Balance qty update; weighted avg on IN; TRANSFER moves | **No cancel service** | Partial |
| Payment | Cash/bank ↔ AR/AP journal | Reverse JE | Implemented |
| Payment allocate | GFK allocation; invoice paid amounts | Release on invoice cancel | Implemented API |

Credit sales only at invoice time (no cash-sale mode) — README + services.
