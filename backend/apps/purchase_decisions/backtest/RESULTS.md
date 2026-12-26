# Backtest of the purchase-decision engine

Written by `run.py`; do not edit.

Three choices are made on the periods that end by 2025. The periods of 2026 are only a check.

1. Method. The simplest stays unless another has an error at least 5 % lower for both period lengths.
2. Shared spread. The smallest one with which the total of a decision (days without stock, cash tied up) falls inside
   its range at least 80 % of the time, for both period lengths.
3. Smallest chance to be sold. The highest one that loses no more demand than a trader who orders again what was sold
   in the last period, for both period lengths.

The limits in these rules were set after a first look at the same data, so 2026 is a check and not a blind test. The
data is synthetic: the figures say that the engine works as designed, not what it is worth to a real company.

## 1. Method

| Days | Periods | Method | Error (1 = first method) | Absolute error / demand | Bias / demand | Cases | Left out: ran out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 28 | 2024-25 (chooses) | mean of 26 weeks | 1.000 | 0.88 | +0.006 | 17155 | 588 |
| 28 | 2024-25 (chooses) | mean of 8 weeks | 1.232 | 1.00 | +0.019 | 17155 | 588 |
| 28 | 2024-25 (chooses) | Croston (SBA) | 1.004 | 0.89 | +0.016 | 17155 | 588 |
| 28 | 2024-25 (chooses) | TSB | 1.091 | 0.92 | +0.003 | 17155 | 588 |
| 28 | 2026 (check) | mean of 26 weeks | 1.000 | 0.90 | +0.020 | 10352 | 384 |
| 28 | 2026 (check) | mean of 8 weeks | 1.195 | 0.97 | +0.011 | 10352 | 384 |
| 28 | 2026 (check) | Croston (SBA) | 1.006 | 0.91 | +0.038 | 10352 | 384 |
| 28 | 2026 (check) | TSB | 1.070 | 0.91 | -0.002 | 10352 | 384 |
| 56 | 2024-25 (chooses) | mean of 26 weeks | 1.000 | 0.68 | +0.017 | 15777 | 990 |
| 56 | 2024-25 (chooses) | mean of 8 weeks | 1.319 | 0.85 | +0.032 | 15777 | 990 |
| 56 | 2024-25 (chooses) | Croston (SBA) | 1.006 | 0.69 | +0.027 | 15777 | 990 |
| 56 | 2024-25 (chooses) | TSB | 1.124 | 0.74 | +0.016 | 15777 | 990 |
| 56 | 2026 (check) | mean of 26 weeks | 1.000 | 0.70 | +0.019 | 9136 | 624 |
| 56 | 2026 (check) | mean of 8 weeks | 1.263 | 0.80 | +0.008 | 9136 | 624 |
| 56 | 2026 (check) | Croston (SBA) | 1.008 | 0.71 | +0.038 | 9136 | 624 |
| 56 | 2026 (check) | TSB | 1.102 | 0.72 | -0.008 | 9136 | 624 |

**Chosen: mean of 26 weeks.**

## 2. Ranges

Nominal: 80 % within, 10 % below, 10 % above.

| Shared spread | Days | Cash tied up within | Days without stock within | Decisions |
| --- | --- | --- | --- | --- |
| 0.0 | 28 | 82 % | 79 % | 95 |
| 0.0 | 56 | 72 % | 73 % | 90 |
| 0.15 | 28 | 83 % | 83 % | 95 |
| 0.15 | 56 | 81 % | 79 % | 90 |
| 0.2 | 28 | 86 % | 85 % | 95 |
| 0.2 | 56 | 86 % | 81 % | 90 |
| 0.25 | 28 | 87 % | 88 % | 95 |
| 0.25 | 56 | 89 % | 86 % | 90 |
| 0.3 | 28 | 92 % | 87 % | 95 |
| 0.3 | 56 | 90 % | 88 % | 90 |

**Chosen: 0.2.** With it:

| Periods | Days | Figure | Within | Below | Above | Count |
| --- | --- | --- | --- | --- | --- | --- |
| 2024-25 (chooses) | 28 | Demand of one product, 5 units or more expected | 86 % | 5 % | 9 % | 351 |
| 2024-25 (chooses) | 28 | Demand of one product, fewer than 5 units expected | 89 % | 0 % | 11 % | 1449 |
| 2024-25 (chooses) | 28 | Total: cash tied up | 86 % | 4 % | 9 % | 95 |
| 2024-25 (chooses) | 28 | Total: days without stock | 85 % | 9 % | 5 % | 95 |
| 2024-25 (chooses) | 56 | Demand of one product, 5 units or more expected | 82 % | 7 % | 10 % | 676 |
| 2024-25 (chooses) | 56 | Demand of one product, fewer than 5 units expected | 84 % | 0 % | 16 % | 1024 |
| 2024-25 (chooses) | 56 | Total: cash tied up | 86 % | 2 % | 12 % | 90 |
| 2024-25 (chooses) | 56 | Total: days without stock | 81 % | 10 % | 9 % | 90 |
| 2026 (check) | 28 | Demand of one product, 5 units or more expected | 89 % | 2 % | 9 % | 216 |
| 2026 (check) | 28 | Demand of one product, fewer than 5 units expected | 91 % | 0 % | 9 % | 884 |
| 2026 (check) | 28 | Total: cash tied up | 82 % | 5 % | 13 % | 55 |
| 2026 (check) | 28 | Total: days without stock | 84 % | 9 % | 7 % | 55 |
| 2026 (check) | 56 | Demand of one product, 5 units or more expected | 81 % | 8 % | 12 % | 413 |
| 2026 (check) | 56 | Demand of one product, fewer than 5 units expected | 82 % | 0 % | 17 % | 587 |
| 2026 (check) | 56 | Total: cash tied up | 82 % | 4 % | 14 % | 50 |
| 2026 (check) | 56 | Total: days without stock | 84 % | 8 % | 8 % | 50 |

## 3. Proposal

Shares are of the demand at cost. No budget limit in the first table.

| Periods | Days | Plan | Days without stock per product | Demand lost | Bought | Left at the end | Decisions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2024-25 (chooses) | 28 | buy nothing | 20.5 | 80 % | 0 % | 8 % | 95 |
| 2024-25 (chooses) | 28 | repeat the last period | 14.7 | 55 % | 86 % | 68 % | 95 |
| 2024-25 (chooses) | 28 | chance of 50% | 18.4 | 68 % | 21 % | 18 % | 95 |
| 2024-25 (chooses) | 28 | chance of 40% | 17.0 | 61 % | 37 % | 27 % | 95 |
| 2024-25 (chooses) | 28 | chance of 30% | 14.5 | 54 % | 65 % | 47 % | 95 |
| 2024-25 (chooses) | 28 | chance of 20% | 11.5 | 45 % | 106 % | 79 % | 95 |
| 2024-25 (chooses) | 56 | buy nothing | 44.7 | 88 % | 0 % | 2 % | 90 |
| 2024-25 (chooses) | 56 | repeat the last period | 22.5 | 41 % | 95 % | 51 % | 90 |
| 2024-25 (chooses) | 56 | chance of 50% | 27.8 | 51 % | 57 % | 22 % | 90 |
| 2024-25 (chooses) | 56 | chance of 40% | 22.8 | 43 % | 78 % | 35 % | 90 |
| 2024-25 (chooses) | 56 | chance of 30% | 19.1 | 36 % | 98 % | 48 % | 90 |
| 2024-25 (chooses) | 56 | chance of 20% | 12.2 | 25 % | 137 % | 76 % | 90 |
| 2026 (check) | 28 | buy nothing | 21.0 | 81 % | 0 % | 7 % | 55 |
| 2026 (check) | 28 | repeat the last period | 14.9 | 56 % | 85 % | 67 % | 55 |
| 2026 (check) | 28 | chance of 50% | 18.5 | 65 % | 26 % | 17 % | 55 |
| 2026 (check) | 28 | chance of 40% | 16.9 | 59 % | 43 % | 28 % | 55 |
| 2026 (check) | 28 | chance of 30% | 14.4 | 51 % | 72 % | 49 % | 55 |
| 2026 (check) | 28 | chance of 20% | 11.1 | 42 % | 118 % | 86 % | 55 |
| 2026 (check) | 56 | buy nothing | 45.8 | 89 % | 0 % | 2 % | 50 |
| 2026 (check) | 56 | repeat the last period | 23.9 | 44 % | 92 % | 48 % | 50 |
| 2026 (check) | 56 | chance of 50% | 27.7 | 50 % | 59 % | 22 % | 50 |
| 2026 (check) | 56 | chance of 40% | 22.4 | 43 % | 79 % | 34 % | 50 |
| 2026 (check) | 56 | chance of 30% | 18.3 | 37 % | 98 % | 47 % | 50 |
| 2026 (check) | 56 | chance of 20% | 11.4 | 27 % | 136 % | 75 % | 50 |

**Chosen: 30%.**

The same money for both, as a share of what the trader needs to repeat the last period:

| Periods | Days | Money | Plan | Days without stock per product | Demand lost | Bought | Left at the end | Decisions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2024-25 (chooses) | 28 | 100% | repeat the last period | 14.7 | 55 % | 86 % | 68 % | 95 |
| 2024-25 (chooses) | 28 | 100% | proposal | 14.9 | 55 % | 60 % | 43 % | 95 |
| 2024-25 (chooses) | 28 | 50% | repeat the last period | 15.8 | 64 % | 42 % | 33 % | 95 |
| 2024-25 (chooses) | 28 | 50% | proposal | 16.1 | 62 % | 40 % | 30 % | 95 |
| 2024-25 (chooses) | 56 | 100% | repeat the last period | 22.5 | 41 % | 95 % | 51 % | 90 |
| 2024-25 (chooses) | 56 | 100% | proposal | 21.2 | 39 % | 87 % | 41 % | 90 |
| 2024-25 (chooses) | 56 | 50% | repeat the last period | 27.3 | 58 % | 47 % | 19 % | 90 |
| 2024-25 (chooses) | 56 | 50% | proposal | 29.5 | 57 % | 48 % | 18 % | 90 |
| 2026 (check) | 28 | 100% | repeat the last period | 14.9 | 56 % | 85 % | 67 % | 55 |
| 2026 (check) | 28 | 100% | proposal | 14.7 | 52 % | 67 % | 46 % | 55 |
| 2026 (check) | 28 | 50% | repeat the last period | 16.1 | 63 % | 41 % | 31 % | 55 |
| 2026 (check) | 28 | 50% | proposal | 16.6 | 59 % | 41 % | 27 % | 55 |
| 2026 (check) | 56 | 100% | repeat the last period | 23.9 | 44 % | 92 % | 48 % | 50 |
| 2026 (check) | 56 | 100% | proposal | 20.8 | 41 % | 85 % | 38 % | 50 |
| 2026 (check) | 56 | 50% | repeat the last period | 28.9 | 60 % | 46 % | 18 % | 50 |
| 2026 (check) | 56 | 50% | proposal | 30.3 | 57 % | 46 % | 16 % | 50 |

Lines with the reason `rarely_sold` (nothing proposed, empty shelf): 1332 of 5600.
