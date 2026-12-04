# Wethaq — Design Diagrams

Diagrams for the graduation release (DOC-05). The text files in `source/` are the only source of truth; `exported/` is generated from them and committed so that documents and the final report can embed the images.

- Edit a diagram: change `source/<id>.mmd` (Mermaid) or `source/<id>.puml` (PlantUML), then run `./export.sh <id>` and commit source and exports together.
- Tools: `npm i -g @mermaid-js/mermaid-cli` (provides `mmdc`) and `brew install plantuml` (macOS) or `sudo apt install plantuml` (Ubuntu/WSL).
- `mermaid-config.json` holds the shared Mermaid theme, font and spacing; `export.sh` passes it to every render. Do not set fonts or themes in individual files.
- These diagrams are complete for the docs (SVG zooms without loss). Several are too dense to print at a readable size (about 7 pt) on an A4 page; the final report uses simplified "book cuts" of those figures, made when the thesis chapters are written.
- Every source file starts with a header: id, title, status, sources, verified-at commit, requirements.
- Status: **As-is** = exists in `main` (verified at the commit shown) · **Target** = designed, not built (dashed) · **Stretch** = only after the Week 11 gate.
- Diagrams mark design changes that are not yet in architecture.md or the ADRs as «proposed» and cite an open item (`OI-nn`) from [architecture.md §16.1](../architecture.md#161-open-items-found-while-drawing-the-diagrams-doc-05).
- Documents embed `exported/<id>.svg` and link the source. Do not paste the same diagram inline elsewhere.

## Index

Listed in reading order (requirements → structure → behavior → data → security → evaluation → deployment).

| Id | Title | Type | Status | Verified at | Used in |
| --- | --- | --- | --- | --- | --- |
| [uc-analytics](source/uc-analytics.puml) | Use cases of the conversational analytics subsystem | UML use case | Target | `8bf0922` | [srs.md §5](../../02-requirements/srs.md) |
| [c4-1-context](source/c4-1-context.mmd) | System context: people, Wethaq, external systems | C4 level 1 | Target | `8bf0922` | [architecture.md §2](../architecture.md) |
| [c4-2-containers](source/c4-2-containers.mmd) | Containers: web app (nginx), backend API with `analytics_agent` and the harness, PostgreSQL, Ollama, volumes | C4 level 2 | Target + As-is | `8bf0922` | [architecture.md §3](../architecture.md) |
| [c4-3-analytics-agent](source/c4-3-analytics-agent.mmd) | Components of `analytics_agent` and the ERP code it reuses | C4 level 3 | Target + As-is | `8bf0922` | [architecture.md §4](../architecture.md) |
| [class-contracts](source/class-contracts.puml) | Data contracts: Plan, Period, EntityRef, ToolContext, Tool, Facts, VizSpec, AskResponse | UML class | Target | `8bf0922` | [architecture.md §4.2, §7.1, §8](../architecture.md), [ADR-0003](../../adr/0003-structured-output.md) |
| [act-ask-outcomes](source/act-ask-outcomes.puml) | Answering a question: validation kinds, one repair, budgets, re-planning, grounding, five outcomes | UML activity | Target | `8bf0922` | [architecture.md §5](../architecture.md) |
| [seq-ask-pipeline](source/seq-ask-pipeline.mmd) | Ask pipeline: a two-step question answered with grounded numbers | UML sequence | Target | `8bf0922` | [architecture.md §5](../architecture.md) |
| [seq-ask-failures](source/seq-ask-failures.mmd) | Ask pipeline: every non-happy path and fallback | UML sequence | Target | `8bf0922` | [architecture.md §5.2, §6](../architecture.md) |
| [erd-traces](source/erd-traces.puml) | Trace tables, constraints, append-only layers | ERD (crow's foot) | Target + As-is (ERP tables) | `8bf0922` | [architecture.md §9](../architecture.md), [ADR-0004](../../adr/0004-trace-storage.md) |
| [trust-boundaries](source/trust-boundaries.mmd) | Trust boundaries of the ask path: crossings, controls, requirements | Security data-flow | Target | `8bf0922` | [architecture.md §12](../architecture.md) |
| [eval-pipeline](source/eval-pipeline.mmd) | Evaluation: synthetic data → independent gold → harness B1 / B2 / B3 → results package | Data-flow | Target | `8bf0922` | evaluation design doc (to be written), [proposal §8](../../00-proposal/graduation-proposal.md) |
| [deploy-dev](source/deploy-dev.mmd) | Development environment: laptops, `wethaq-server` over Tailscale, GitHub CI | UML deployment | As-is (verified against dev-environment.md Part B) | `8bf0922` | [dev-environment.md](../../06-dev/dev-environment.md) |
| [deploy-demo](source/deploy-demo.mmd) | Demo deployment with Docker Compose (CPU-only, optional GPU override) | UML deployment | As-is + Target (`frontend`, harness) | `8bf0922` | [architecture.md §3](../architecture.md) |

## Open items

The open items these diagrams cite (`OI-nn`) are listed in [architecture.md §16.1](../architecture.md#161-open-items-found-while-drawing-the-diagrams-doc-05).
