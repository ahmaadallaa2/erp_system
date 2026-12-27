# 0013. A live dashboard: our own charts, GSAP, and 3D behind sign-in

Date: 2026-12-27
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: amends [ADR-0002](0002-chart-library.md) (decision 2, the library) and [ADR-0005](0005-welcome-page-3d.md) (no GSAP, 3D on public pages only)

## Context

- The leader found the working pages too traditional and asked for a full redesign with live charts, made with three.js and GSAP.
- Recharts gave us axes, bars and lines. What we needed beyond that we had to work around: right to left, unfinished months, a signed or mirrored month, a move from one set of figures to the next. It was also the largest part of the first chart.
- ADR-0002 keeps the drawing behind one component, and the server decides the mark. So the library can change without touching the agent, the viz spec or the benchmark.

## Decision

1. **Our own drawing in `Plot.tsx`**: SVG drawn by React, moved by GSAP, about 4 kB gzip. Marks: `bar`, `line`, `stack`, `columns` (figures that may be negative) and `mirror` (in above the line, out below it). `recharts` is removed. The spec of the server, its rules and the "show data" table do not change.
2. **GSAP, pinned** (3.15.1, 27 kB gzip), under its standard no-charge licence. Only the charts and the 3D field import it, so it comes with the first of them. Numbers, menu and tabs use the browser's own animation.
3. **One 3D view behind sign-in: the days of the period** at the top of the overview, sales and purchases. A year has 365 values in two directions, week and weekday, and as columns on a floor they show seasons, busy weekdays and the best day at once. A flat calendar of the same days is one press away. Everything else on the dashboard stays flat: 3D for a monthly series only makes it harder to read.
4. **The same border as ADR-0005**: `mountField` knows three and nothing of React, `Field.tsx` the reverse. The words over the canvas are HTML.
5. **Every figure still comes from the API** (`GET /api/dashboard/days/`). The heights, and the numbers that run up to their value, are decoration: hidden from screen readers, and they end on the text of the server.

## Consequences

- We maintain a small chart engine. It has no zoom, no time axis and no legend that filters, and needs none.
- three (143 kB gzip) is now also loaded by whoever opens a dashboard with sales or purchases. It comes after the figures, never before them, and a browser without WebGL2 does not download it: plain month columns stand there instead.
- With reduced motion, nothing moves and everything can still be read. The field draws only when something changes, so an open dashboard costs nothing.
- The API gives at most 400 days. A longer period, or an older server without this endpoint, is shown by month.
- A 3D column is for finding a day, not for measuring it. The exact amount is in its card, by pointer or arrow keys, and pressing it opens the invoices of that day.
