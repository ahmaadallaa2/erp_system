# Wethaq Documentation

This folder is the single source of truth for Wethaq (وثاق). The code is the final authority: if a document disagrees with the code, the document is wrong and must be fixed.

| Folder | Contents | Status |
| --- | --- | --- |
| `00-proposal/` | Graduation project proposal: academic scope, method, evaluation plan | v2.1 final |
| `01-vision/` | Problem statement, vision, scope, users | Draft v0.2 |
| `02-requirements/` | SRS: functional and non-functional requirements, user stories; tool catalog | SRS v1.0, tool catalog v0.2 |
| `03-as-is/` | What the code does today, verified against the code | API reference |
| `04-design/` | Target architecture, foundation of the agent, synthetic data generator, diagrams | architecture.md draft v0.2 · 13 diagrams in `diagrams/` |
| `05-features/` | One folder per feature, from the requirements to the release; the list of features and engineering tasks | started 2026-12-29 |
| `06-dev/` | Development environment runbook: Windows laptop setup, server access, workflow, server operations, troubleshooting · [how we build with AI agents](06-dev/ai-engineering-team.md) · evaluation runbook | v1.0 |
| `images/` | Screenshots of the front page | |
| `adr/` | Architecture Decision Records, one file per decision | 0001–0022 |

## For the defence

- [`06-dev/evaluation-runbook.md`](06-dev/evaluation-runbook.md): how to run the benchmark with the real model
- [`07-report/`](07-report/README.md): draft of the final report; the results are pending
- [`08-defence/`](08-defence/README.md): demo script, slide outline, 30 questions and answers

## Rules

1. One topic has one document. Do not copy content between documents; link instead.
2. Update the document in the same change as the code it describes.
3. Record significant technical decisions as ADRs (`adr/0001-short-title.md`).
