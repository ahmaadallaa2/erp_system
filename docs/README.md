# Wethaq Documentation

This folder is the single source of truth for Wethaq (وثاق). The code is the final authority: if a document disagrees with the code, the document is wrong and must be fixed.

| Folder | Contents | Status |
| --- | --- | --- |
| `00-proposal/` | Graduation project proposal: academic scope, method, evaluation plan | v2.0 final, submitted for supervisor approval |
| `01-vision/` | Problem statement, vision, scope, users | Draft v0.2 |
| `02-requirements/` | SRS: functional and non-functional requirements, user stories | Not started |
| `03-as-is/` | What the code does today, verified against the code (ERD, workflows, API reference) | API reference only |
| `04-design/` | Target architecture, AI layer design, diagrams, UI design system | Not started |
| `05-roadmap/` | Gap analysis (keep / fix / rebuild / new), backlog, milestones | Not started |
| `adr/` | Architecture Decision Records, one file per decision | Empty |
| `archive/` | Superseded documents kept for reference only. Do not trust them. | 4 files |

## Rules

1. One topic has one document. Do not copy content between documents; link instead.
2. Update the document in the same change as the code it describes.
3. Record significant technical decisions as ADRs (`adr/0001-short-title.md`).
4. Never edit files in `archive/`.
