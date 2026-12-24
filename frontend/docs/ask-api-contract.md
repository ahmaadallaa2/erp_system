# Ask Wethaq: page types compared with the API contract

Compared on 2026-12-24: `src/pages/ask-wethaq/types.ts` (and the components that render it) with
`docs/04-design/architecture.md` §5.2, §7.1 and §8, and the class diagram `class-contracts`.
Neither side is changed here. The page keeps its stub until `POST /api/analytics/ask/` exists.

**Result.** The enums agree. The envelope does not: the page's view model needs data that §8 does not return, and §8
returns one thing the page never shows, the explanation text. A mapper alone can close the group A items. Group B needs
a decision, because the missing data exists only on the server and the page must not calculate or invent it.

## Already equal

- The five outcomes: `answered`, `clarification`, `refused`, `not_available`, `failed`.
- `VizIntent` (6 values), `VizMark` (5 values), `version`, `language`, `direction`, `title`, `source.tool_call_seq`.
- Amounts as decimal strings in `viz.table.rows`.

## A. Work for the page (no change to the contract)

| # | Contract | Page today | Change |
|---|---|---|---|
| A1 | The response envelope (`turn_id`, `conversation_id`, `language`, `answer`, `explanation_source`, `viz`, `provenance`, `timings_ms`) | No type for it; only `VizSpec` is typed | Add an `AskResponse` type and a mapper to `TurnResult` |
| A2 | `answer`: 2 to 4 sentences of explanation, required by FR-22 | `AnswerView` has no field for it and `AnswerCard` does not render it, so the text would be lost | Add `explanation` to `AnswerView` and show it in the card |
| A3 | `conversation_id` in the request and the response (FR-03) | `AskOptions` has no such field. Every question would start a new conversation, so "and last month?" would not work | Keep the id with the turns, send it, and drop it on "new conversation" |
| A4 | `mark: "line"` for trends of more than 3 points | `chart.kind` is only `"bar"` | Add a line view. ADR-0002 chose Recharts; the page draws its own bars, so either use Recharts or amend the ADR |
| A5 | Horizontal bars above 8 categories or with long labels (§7.2) | Vertical bars only | Add the horizontal form |
| A6 | A series can be negative (net profit) | `BarChart` clamps the height at 0, so a loss looks like zero | Draw below the baseline |
| A7 | `y.format` and `y.unit` | `BarChart` always prints the currency, also for quantities and counts | Pass the format through |
| A8 | Raw strings (`"125000.00"`) with a `format` per column | `DataTable` prints the string as it comes; the fixtures are already formatted (`"1,240,000.00"`) | Format in the mapper, by `format` |
| A9 | `direction` and `language` belong to the answer (FR-02) | The card follows the interface language | Set `dir` and `lang` on the card from the response |
| A10 | `clarification` (string) | `prompt` | Rename in the mapper |
| A11 | `turn_id` | `reference` (failed answers, sources panel) | Use `turn_id` |
| A12 | Provenance lists the tools and their resolved parameters (FR-23), and the time zone | `SourcesView` has neither | Add both to the sources panel |
| A13 | Question of 1 to 1000 characters (FR-01) | No limit in the box | Add `maxLength` |

## B. Decisions for the contract (before the agent is built)

| # | The page needs | §8 today | Recommendation |
|---|---|---|---|
| B1 | A chosen candidate is sent as `candidateId` | The request has only the question and `conversation_id` | Add an optional `candidate_id`. The server checks it against the candidates stored on the previous turn (OI-13). Sending only the text repeats the ambiguity |
| B2 | Candidate: `id`, `label`, `meta` ("Customer · Riyadh") | `candidates: []`, no shape. The class diagram says `EntityRef`; the AI-S1 draft says `id`, `code`, `name`, `is_active` | Define `{id, type, code, name, is_active}`. The page builds the label and translates `type` |
| B3 | KPI: a number, its `format`, and which one is the main figure | `kpis: []`, no shape. The page's `VizSpec` guesses `{label, value}` as strings | Define `{label, value, format, unit}`; the first one is the main figure |
| B4 | Change against a previous period: percentage, label, polarity | `derived` is stored in the trace and not returned | Add an optional `delta` to the KPI, from `derived`. Without it the page shows no change; it must not compute one |
| B5 | Why it was refused: a write request, or no permission (two different titles) | Only `outcome: "refused"` | Return `reason_code` (a closed list). It also covers a user without a data scope (OI-23) |
| B6 | No data in the period (the page has a separate state) | Cannot be told from a total of 0.00 | Return `document_count`, as in the AI-S1 draft §6.3 |
| B7 | Scope ("Company · All branches") | Not returned | Return `provenance.scope`. This is also what makes OI-21 safe: an all-branches total is labelled as one |
| B8 | Period of the answer | Only inside the parameters of each tool | Return `provenance.period` (resolved dates) |
| B9 | "Data updated at" | Not returned, although §13 says the demo shows "data as of" | Return `provenance.data_as_of` |
| B10 | Status codes: no AIUser role, question too long, model not reachable | Not specified | 400 for an invalid question, 403 without the role, otherwise 200 with an `outcome`. The page shows "not available yet" only for a missing endpoint |

## C. Remove from the page, or make optional

No tool returns these, so nothing should fill them in:

- `formulas` (how each figure was calculated), `filters`, `records` as sentences, and the link to the source records.
- `suggestions` (follow-up questions). Fixed examples from the dictionary are enough for this release.
- `highlight` on a bar, `highlightRow`, `total` and `sortedBy` in the table, unless the visualization rules (§7.2) define them.
- `action` on a refusal (a button that opens another screen). The page can choose the target itself from `reason_code`.

## D. The document to correct

- §11 describes `src/features/analytics/` and the route `/analytics`. The code is `src/pages/ask-wethaq/` and `/ask`.
- The §8 example has `"end_date": "2026-11-30"` for a dataset whose "today" is 2026-11-15 (OI-20).
