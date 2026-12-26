# 0007. The ERP grows beside the evaluation of Ask Wethaq

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0004](0004-trace-storage.md) · [`vision-and-scope.md`](../01-vision/vision-and-scope.md) · proposal v2.1 §8

## Context

- The leader decided on 2026-12-26 that the ERP is not frozen. It has to cover a whole trading company in Saudi Arabia: transfer requests, credit limits, closed periods, expenses, stock counts, statements, VAT, discounts, returns, ZATCA, quotations, purchase orders and import.
- Ask Wethaq is the core of the graduation project. Its evaluation compares answers with the ground truth of `wethaq-syn-v1`, which was made by the ERP as it was at tag `dataset-v1.0`.
- VAT, discounts and returns change what "sales" means in the reports, the dashboards and the tools.

## Decision

1. **Two tracks.** Work on the ERP and work on Ask Wethaq are separate branches and separate pull requests.
2. **An addition is off until a company uses it.** It adds tables and nullable fields. A company without VAT, limits, due dates or closed periods gets the same documents, entries and figures as before.
3. **The evaluation runs on a tag of the code** and on the frozen database `wethaq_syn`. What is merged after the tag does not change its results.
4. **The figures of the tools keep their meaning.** Sales and purchases are without VAT and after discounts and returns. For a dataset that has none of them this is the same number as today.
5. **None of this is part of the graduation scope** of proposal v2.1. The report describes it as work on the product.

## Consequences

- The generator of the synthetic data still makes the same dataset, and its fingerprint stays the check for point 2.
- The report must not count the ERP additions as results of the project.
- Every addition brings its own migration, tests and lines in `docs/03-as-is/api-reference.md`.
