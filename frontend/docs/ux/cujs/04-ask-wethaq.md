# CUJ 04: Ask Wethaq a question

**Actor:** A manager with access to the analytics agent.
**Platform:** Desktop web, 1280px and wider.
**Status:** The backend (`backend/apps/analytics_agent`, `POST /api/analytics/ask/`) does not exist yet,
so today the page can be audited with the development previews and its unavailable state only. The rest is the target behaviour from
`docs/04-design/architecture.md`.

## Goal

Get a grounded number (and a chart) for a business question in Arabic or English, without building a
report.

## Steps

1. Open Ask Wethaq from the sidebar, or type a question on the dashboard.
2. Type a question, or pick a suggested one.
3. Read the answer: the number, its period and scope, and the chart.
4. Ask a follow-up, or rephrase.

## Success criteria

- A question typed on the dashboard is asked once on arrival, and not again on reload or Back.
- Suggested questions are complete. None contain a placeholder the user has to edit.
- When the service is unavailable, the page says so plainly, keeps the typed question, and offers to retry.
- The page and the sidebar use one name for the feature.
- Every number comes from a tool result (hard rule in `CLAUDE.md`), and the answer says which period and
  branch it covers.

## Failure states to handle

- Service unavailable or timeout: clear message, the question stays in the box, retry.
- Question outside the tools' scope: say what can be asked instead.
- No permission: say so.
