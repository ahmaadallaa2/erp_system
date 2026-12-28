# Ask Wethaq: page types compared with the API contract

Compared on 2026-12-24 with `docs/04-design/architecture.md` §5.2, §7.1 and §8, and the class diagram `class-contracts`.

**Status on 2026-12-25.** The leader accepted **B1 to B10** as recommended. The page is built against the result, which is
written in full in [The agreed reply](#the-agreed-reply): the types are in `src/pages/ask-wethaq/contract.ts`, and
`mapper.ts` is the only place that reads them. A1 to A13 are done and the items of section C are gone from the page. The
page calls `POST /api/analytics/ask/`, which exists since 2026-12-25. Section E lists what came up while building and how it
was settled.

## Already equal

- The five outcomes: `answered`, `clarification`, `refused`, `not_available`, `failed`.
- `VizIntent` (6 values), `VizMark` (5 values), `version`, `language`, `direction`, `title`, `source.tool_call_seq`.
- Amounts as decimal strings in `viz.table.rows`.

## A. Work for the page (no change to the contract): done

The column "Page today" describes the page before this work.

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

## B. Decisions for the contract: accepted by the leader, 2026-12-25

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

## C. Removed from the page

No tool returns these, so nothing should fill them in:

- `formulas` (how each figure was calculated), `filters`, `records` as sentences, and the link to the source records.
- `suggestions` (follow-up questions). Fixed examples from the dictionary are enough for this release.
- `highlight` on a bar, `highlightRow`, `total` and `sortedBy` in the table, unless the visualization rules (§7.2) define them.
- `action` on a refusal (a button that opens another screen). The page can choose the target itself from `reason_code`.

The page marks one bar itself, and asks nothing of the server for it: when a bar chart of names arrives in falling order with a clear first, the first bar is gold and its name and value stand at the top of the card. Both are read from the first row of `viz.table`; nothing is compared or added up beyond checking that order. A question for a name ("who", "the biggest") puts that name first and the total beside it; any other question puts the total first. "First of 14" is `viz.table.total_rows`.

## D. The document to correct

- §11 describes `src/features/analytics/` and the route `/analytics`. The code is `src/pages/ask-wethaq/` and `/ask`.
- The §8 example has `"end_date": "2026-11-30"` for a dataset whose "today" is 2026-11-15 (OI-20).
- §8 needs the accepted points B1 to B10. The pull request that builds the endpoint updates it; until then the reply below is the agreed one.

## E. Found while building the page: settled with the endpoint, 2026-12-25

| # | Point | Answer of the server |
|---|---|---|
| E1 | A record parameter as a UUID says nothing to a reader | `{ "id", "code", "name" }` in `provenance.tools[].params` |
| E2 | A cut table would look complete | `viz.table.total_rows`, and the server adds "The table shows 5 of 147" to `answer` |
| E3 | The note of a branch income statement has no field | The server adds it to `answer`, also when the model wrote the text |
| E4 | An unknown or foreign `conversation_id` | 400 with the field `conversation_id`. A candidate that was not offered: 400 with `candidate_id` |
| E5 | The closed list of `reason_code` | `docs/04-design/architecture.md` §8 |

## The agreed reply

Request: `{ "question": "1 to 1000 characters", "conversation_id": "uuid, optional", "candidate_id": "uuid, optional" }`

```json
{
  "turn_id": "uuid", "conversation_id": "uuid",
  "outcome": "answered", "language": "ar",
  "answer": "…", "explanation_source": "llm",
  "viz": {
    "version": "1", "intent": "comparison", "mark": "bar", "language": "ar", "direction": "rtl", "title": "…",
    "x": { "field": "label", "type": "nominal", "title": "العميل" },
    "y": { "field": "value", "type": "quantitative", "format": "currency", "unit": "SAR", "title": "الإيراد" },
    "kpis": [ { "label": "…", "value": "1240000.00", "format": "currency", "unit": "SAR",
                "delta": { "pct": "12.4", "polarity": "up_good", "label": "عن الشهر السابق" } } ],
    "table": { "columns": [ { "field": "label", "title": "العميل" }, { "field": "value", "title": "الإيراد", "format": "currency" } ],
               "rows": [ { "label": "…", "value": "940000.00" } ], "total_rows": 10 },
    "source": { "tool_call_seq": 1 }
  },
  "clarification": null,
  "candidates": [ { "id": "uuid", "type": "customer", "code": "CUST-00014", "name": "…", "is_active": true } ],
  "reason_code": null,
  "document_count": 812,
  "provenance": {
    "tools": [ { "name": "sales_summary", "params": { "start_date": "2026-01-01", "end_date": "2026-11-15", "metric": "revenue", "group_by": "customer", "top_n": 10 } } ],
    "data_source": "…", "currency": "SAR", "timezone": "Asia/Riyadh",
    "period": { "start_date": "2026-01-01", "end_date": "2026-11-15" },
    "scope": { "company": "…", "branch": null },
    "data_as_of": "2026-11-15T09:30:00Z"
  },
  "timings_ms": { "total": 23110, "llm": 20480, "tools": 410 }
}
```

- `format`: `currency`, `quantity`, `integer`, `decimal` or `percent`. Values are decimal strings; the page groups the digits and never rounds or adds them.
- An answer from several tool calls has a figure for each of them in `kpis`, and `label` says whose it is and, when they differ, for which period: `"Sales: Fan in October 2026"`. `viz.source.tool_call_seq` is the call whose rows are shown, which is not always the last one.
- `polarity`: `up_good`, `down_good` or `neutral`. `delta` is left out when the server did not work one out.
- `period: null` means the tool takes no period (stock balances are always the current ones). `start_date: null` means everything up to `end_date`. `scope.branch: null` means all branches. A field that is missing shows as "not stated".
- `metric` and `group_by` are sent also when they are the defaults, because the page shows them with every answer.
- `document_count: 0` shows "no data for this period" and no number, not even 0.00.
- `answered` needs `viz.table`. A reply without it, or with an unknown `outcome`, shows as a failure.

| Status | Page |
|---|---|
| 200 | The outcome |
| 400 | "The server didn't accept this question", with its message |
| 401 | The token is renewed once, then the sign-in page |
| 403 | "Ask Wethaq isn't switched on for your account" |
| 404 | "Not available yet" |
| 429 | "Too many questions" |
| 504, or no reply in 130 s | "The answer took too long" (the server's own limit is 120 s, NFR-07) |
| Other, or no connection | A failure that can be tried again; the question is kept |
