# 0003. Structured-output method for the LLM plan

Date: 2026-12-01
Status: Accepted
Deciders: Ahmed Alaa (Team Leader), for team review
Related: [SRS](../02-requirements/srs.md) open item 3 · FR-04–FR-10, FR-14, FR-15, FR-17 · C-1 · NFR-03, NFR-10 · [Tool catalog](../02-requirements/tool-catalog.md) · [ADR-0001](0001-local-llm-model.md)

## Context

FR-06 requires the LLM to return its plan as structured data (tool and parameters), never free text or SQL. The plan has to express more than "call a tool": the agent must also be able to **ask for clarification** (FR-15), **refuse** writes (FR-14) and say **not available** (FR-17). FR-10 allows up to 3 tool calls per question, and some steps depend on earlier ones.

Options:

| Option | How it works | Problems |
| --- | --- | --- |
| A. Native tool calling (Ollama `tools`) | The model emits tool calls through its chat template | Behavior depends on each model's template and differs across the ADR-0001 shortlist (some have no tool template); clarify, refuse and not-available become free text; harder to compare models fairly |
| B. **JSON Schema via Ollama `format`** | Ollama turns the schema into a grammar and constrains decoding, so the output always parses | Schema features supported by the grammar converter must be checked (unions, `$defs`) |
| C. Prompted JSON + parse and retry | Ask for JSON in the prompt | No guarantee; more retries and latency on CPU |
| D. Framework (LangChain agents, Instructor) | A library wraps A, B or C | Another layer to debug; less control over timings and raw outputs for traces |

## Decision

1. **Use option B**: every planning call passes `format=<JSON Schema>` to Ollama, through the `ollama` Python client (already a direct dependency), **not** through LangChain. Settings: temperature 0, fixed seed, `num_ctx` from ADR-0001.
2. **One source of truth for schemas**: each tool in the registry declares a Pydantic v2 parameter model. The plan schema is generated from the registry, so the catalog, the prompt, the schema and the validator cannot drift apart. Pydantic v2 is already installed through langchain; pin it explicitly in `requirements.txt`.
3. **Plan shape** (simplified):

   ```json
   {
     "action": "call_tools | clarify | refuse | not_available | answer",
     "intent": "kpi | trend | comparison | composition | distribution | table",
     "tool_calls": [ { "tool": "sales_summary", "params": { } } ],
     "clarification": "string, when action = clarify",
     "reason_code": "write_request | out_of_scope | missing_period | ambiguous_entity | ...",
     "language": "ar | en"
   }
   ```

   `tool_calls` has at most 3 items. `params` is a union keyed by `tool`. `answer` means "the facts already collected are enough". Dates are a `Period` type, either a relative token (`this_month`, `last_quarter`, `last_n_days`…) or explicit dates; **the server resolves relative tokens** in the company time zone (FR-04).
4. **Constraint is not trust.** Constrained decoding only guarantees syntax. The validator re-checks everything (layers L2–L3 in the architecture): types and ranges, cross-field rules (`start_date ≤ end_date`), entity existence in the user's company, permissions and the tool-call budget. Fields such as `company`, `branch` or `user` are **not in the schema**, so they cannot be generated; if they ever appear they are dropped and logged (FR-09).
5. **Bounded loop.** Plan → validate → execute → (re-plan with observations if needed) → explain. At most 3 tool calls (FR-10) and at most 3 planning calls per question.
6. **Invalid plans** (schema-valid but rejected by validation) get **one** repair attempt with the validation errors fed back. If that fails, the user gets a structured failure. Both raw outputs are stored in the trace (FR-06).
7. **The explanation** is a separate, unconstrained text call, checked afterwards by the grounding check (FR-13). See the architecture.

## Consequences

**Positive**

- Plans always parse; the schema-valid rate becomes a property of the method rather than of the model.
- The same schema works with any Ollama model and with cloud APIs that accept a JSON Schema, which keeps the ADR-0001 bake-off fair.
- Clarify, refuse and not-available are first-class, measurable outcomes (abstention quality, proposal 8.3).

**Negative / risks**

- Grammar support for `anyOf`/`oneOf` with `$defs` must be confirmed on our Ollama version. **Fallback**: a flat `params` object containing the union of all optional fields, with the per-tool Pydantic model enforcing the rest in L2. Verify in the Week 3 spike.
- Large schemas lengthen the prompt and slow CPU prompt processing. Keep descriptions short and put the stable parts first so Ollama can reuse its KV cache.
- Constrained decoding can force a syntactically valid but wrong plan where a free-form model would have refused. The benchmark's negative items measure this.
