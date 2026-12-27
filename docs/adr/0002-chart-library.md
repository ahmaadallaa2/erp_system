# 0002. Chart library and visualization spec (RTL)

Date: 2026-12-01
Status: Accepted. The library of decision 2 (Recharts) was replaced on 2026-12-27 by [ADR-0013](0013-live-dashboard.md); the visualization spec stands
Deciders: Ahmed Alaa (Team Leader), for team review
Related: [SRS](../02-requirements/srs.md) open item 2 · FR-18–FR-22 · NFR-08 · Proposal 6.3, 8.4 · [Architecture](../04-design/architecture.md)

## Context

- The frontend (`frontend/package.json`) has **no chart library**. It runs React 19, TypeScript and Vite. The dashboard uses custom KPI and bar widgets.
- The app layout is already right-to-left (`dir="rtl"` in `frontend/src/app/layouts/AppLayout.tsx`). However, `index.html` declares `lang="en"`, and the font stack starts with Inter, which has no Arabic glyphs.
- The SRS requires the **backend** to produce a viz spec from the facts using rules (FR-19). That spec is stored in the trace (FR-24) and scored against the benchmark's expected viz class (`kpi`, `bar`, `line`, `table`, `none`). Every chart needs a "show data" table (FR-20). Charts must render correctly RTL with Arabic labels and SAR amounts (FR-21, NFR-08).

The candidates named in the SRS are Vega-Lite, Recharts and Chart.js.

| Criterion | Vega-Lite (vega-embed) | Recharts | Chart.js (react-chartjs-2) |
| --- | --- | --- | --- |
| Rendering | SVG or canvas from a JSON grammar | SVG React components | Canvas |
| RTL | No RTL mode; reversed scales and axis orientation are set per spec; tooltips need theming | No RTL mode; `XAxis reversed`, `YAxis orientation="right"`; tooltips and legends are HTML and inherit `dir="rtl"` and the page font | `rtl` and `textDirection` options for legend and tooltip; canvas text is harder to style and test |
| Fit with React 19 + TS | Wrapper component; spec typing is loose | Native components, typed props | Wrapper component |
| Bundle weight | Heaviest (Vega runtime and compiler) | Moderate | Light |
| Accessibility | SVG renderer is accessible | SVG, accessible | Canvas: needs extra work |
| Standard, portable spec | **Yes**: the academic NL2VIS target grammar | No | No |

## Decision

1. **The backend emits a small, library-agnostic Wethaq viz spec (v1)**, defined in the [architecture](../04-design/architecture.md#7-visualization). It contains `mark` (`kpi` | `bar` | `line` | `table` | `none`), `intent`, the x and y encodings with types and formats, the language and direction, and always a `table` block. It is built by deterministic rules in `analytics_agent/viz/planner.py`, validated with Pydantic, and stored in the trace.
2. **The frontend renders it with Recharts** (pinned 3.x), through one `VizRenderer` component that maps each `mark` to a component: KPI cards (our own), `BarChart`, `LineChart`, and a data table (our own, reused for FR-20).
3. **RTL rules** (also in `design-system.md` when it is written):
   - When `direction` is `rtl`: `XAxis reversed`, `YAxis orientation="right"`, legend aligned right, and the wrapper div gets `dir="rtl"`.
   - Add an Arabic-capable font ahead of Inter (for example IBM Plex Sans Arabic or Noto Sans Arabic, self-hosted), and set `<html lang>` from the UI language.
   - Format numbers with `Intl.NumberFormat` using **Latin digits** in Arabic (`ar-SA-u-nu-latn`), SAR currency and 2 decimals, so numbers match the facts and the provenance panel (NFR-08). Dates are `YYYY-MM-DD`.
   - Long Arabic category labels: truncate with a tooltip; switch to a horizontal bar when there are more than 8 categories.
   - Since 2026-12-26 the drawing lives in `frontend/src/components/charts/` and serves the dashboard too, which adds several series, stacked bars and sparklines. `VizRenderer` still maps the viz spec to it. The spec (v1) did not change.
4. **No LLM-generated chart code or specs.** The LLM may suggest an `intent` in its plan, but the rules decide the `mark` and can override an intent that does not fit the data shape.

## Consequences

**Positive**

- The spec is ours, small and easy to validate and evaluate. The FR-19 comparison is a simple `mark` match.
- The renderer can be swapped later (for example to Vega-Lite or a mobile chart library) without touching the backend or the traces.
- Recharts fits the existing React and TypeScript code and the existing RTL layout; HTML tooltips need no special RTL theming.

**Negative / risks**

- RTL in Recharts is manual (axis reversal, orientation), so it must be covered by a visual checklist on the Arabic benchmark items (FR-21).
- We give up a standard grammar. If the thesis needs portability, Vega-Lite export can be added later as a pure function of our spec.
- Server-side image export (for the report) is not built in. Use browser screenshots from the demo instead.

**Follow-ups**

- Week 5: one-day spike rendering a bar, line and KPI from hand-written specs in RTL with Arabic labels, before the Week 6 chart integration.
- Add the font and `lang` changes to `design-system.md`.
