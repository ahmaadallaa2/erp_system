"""Synthetic data generator (BE-S2).

Specification: docs/04-design/synthetic-data-generator.md. The generator plans
every document in pure Python, then replays the plan through the ERP's own
posting services under a simulated clock, so journals, stock balances and
average costs are produced by the code under test.
"""
