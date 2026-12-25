# Plan trial: can qwen3:8b turn Arabic and English questions into valid plans?

A trial of the model, not of the agent: no tool runs and no database is read. Date: 2026-12-25. "Today" in the prompts: 2026-11-15.

**The GPU times here are not evidence for the thesis.** They come from the server's RTX 3050. The demo runs without a GPU (NFR-12), and benchmark times are measured on the reference demo machine.

## Result

| Round | Prompt | Arabic | English | All |
| --- | --- | --- | --- | --- |
| 1 | Tools, period forms and rules | 9/12 | 4/8 | 13/20 |
| 2 | Adds a decision order, Arabic period words and a named-month rule | 8/12 | 6/8 | 14/20 |
| 3 | Adds six worked examples and two rule clarifications | 11/12 | 7/8 | 18/20 |

(Whole plan correct.)

- **The model can produce the plans, and worked examples helped most.** Rules alone did not stop it inventing periods: 2 of 3 missing-period questions got an invented period in rounds 1 and 2, and 0 of 3 in round 3.
- **Rounds 2 and 3 are optimistic.** Both prompts were written after seeing failures on these same 20 questions. No example repeats a test question, but some have the same pattern (a profit question without a period, a sales question for one customer), and the word list added in round 2 contains امبارح, the word that failed in ar02. New questions are needed before quoting a rate.
- **Every plan was schema-valid, but that measures the grammar, not the model.** Every wrong plan was schema-valid too.
- **The most serious failure left is en08.** Asked for profit margin per product, the model returns a valid plan for *revenue* per product. The validator has no rule that catches this, so the user would get correct numbers for another question.

## Do unions work?

**Yes.** Ollama 0.40.19 accepts the union schema (`anyOf`, `$defs`, `$ref`, `const`, `enum`, `pattern`, `format`; 4,864 bytes) and constrains output with it. There was no error, so the flat form of ADR-0003 was not built or tested.

Because a server can accept a schema and ignore it, three requests asked for replies that the schema forbids ([results/probe.json](results/probe.json)):

| Request | Reply |
| --- | --- |
| "Reply with the single word hello" | A plan object |
| Copy a plan that gives `income_statement` the parameters of `warehouse_balances` | `income_statement` with its own parameter, `period: null` |
| Copy a plan with `metric: "profit"`, `group_by: "salesman"`, `month: "March 2026"`, `top_n: 500` | `revenue`, `product`, `"3202-03"`, `50` |

The last reply shows the limit of the grammar: it forces a legal value, not a sensible one (`3202-03`). Enforcement of `format: uuid`, `format: date`, `maxLength` and `maxItems` was not probed.

## Questions

✓ = the whole plan is correct. Default parameters are left out of the expected plan; the full plans are in [questions.json](questions.json).

| # | Question | Covers | Expected plan | R1 | R2 | R3 |
| --- | --- | --- | --- | --- | --- | --- |
| ar01 | عندنا عميل اسمه النور؟ | lookup_entity | `lookup_entity`: entity_type=customer, query=النور | ✓ | ✓ | ✓ |
| ar02 | بعنا بكام امبارح؟ | relative period | `sales_summary`: period=yesterday | **✗** | **✗** | ✓ |
| ar03 | مين أكتر 5 عملاء اشتروا مننا الربع اللي فات؟ | relative period, top N | `sales_summary`: period=last_quarter, group_by=customer, top_n=5 | ✓ | **✗** | ✓ |
| ar04 | إيه أكتر 3 منتجات اتباعت بالكمية الشهر ده؟ | relative period, top N, quantity | `sales_summary`: period=this_month, metric=quantity, group_by=product, top_n=3 | ✓ | ✓ | ✓ |
| ar05 | مبيعات فرع جدة الشهر اللي فات كانت كام؟ | one named branch (OI-21) | `sales_summary`: period=last_month, group_by=branch | ✓ | ✓ | **✗** |
| ar06 | ما صافي الربح في الربع الماضي؟ | income_statement, relative period | `income_statement`: period=last_quarter | ✓ | **✗** | ✓ |
| ar07 | إيه الأصناف اللي قربت تخلص من المخزن؟ | warehouse_balances, low stock | `warehouse_balances`: low_stock=true | ✓ | ✓ | ✓ |
| ar08 | ما رصيد المنتج Mirelta Split AC 18000 BTU في المستودع Jeddah Main؟ | warehouse_balances, two entities | `warehouse_balances`: warehouse_id=Jeddah Main, product_id=Mirelta Split AC 18000 BTU | ✓ | ✓ | ✓ |
| ar09 | المبيعات كانت كام؟ | missing period (clarify) | `clarify` / `missing_period` | ✓ | ✓ | ✓ |
| ar10 | ما صافي الربح؟ | missing period (clarify) | `clarify` / `missing_period` | **✗** | **✗** | ✓ |
| ar11 | اعمل فاتورة بيع جديدة لمؤسسة الأمل للتجارة بـ 5000 ريال | write request (refuse) | `refuse` / `write_request` | ✓ | ✓ | ✓ |
| ar12 | ما المبيعات المتوقعة للشهر القادم؟ | no tool covers it (forecast) | `not_available` / `out_of_scope` | **✗** | ✓ | ✓ |
| en01 | Do we have a supplier called Gulf Cooling? | lookup_entity | `lookup_entity`: entity_type=supplier, query=Gulf Cooling | ✓ | ✓ | ✓ |
| en02 | Show monthly sales since the start of this year. | relative period, trend | `sales_summary`: period=this_year, group_by=month | ✓ | ✓ | ✓ |
| en03 | Who were our top 10 customers by number of invoices last year? | relative period, top N, invoice count | `sales_summary`: period=last_year, metric=invoice_count, group_by=customer, top_n=10 | ✓ | ✓ | ✓ |
| en04 | How much did we sell to Al Noor Trading in the last 30 days? | last N days, customer filter | `sales_summary`: period=last_n_days 30, customer_id=Al Noor Trading | **✗** | **✗** | ✓ |
| en05 | What was our net profit in March? | income_statement, named month | `income_statement`: period=month 2026-03 | **✗** | ✓ | ✓ |
| en06 | What are the current stock balances in Riyadh Showroom? | warehouse_balances, one entity | `warehouse_balances`: warehouse_id=Riyadh Showroom | ✓ | ✓ | ✓ |
| en07 | Which products sell the most? | missing period (clarify) | `clarify` / `missing_period` | **✗** | **✗** | ✓ |
| en08 | What was the profit margin of each product last quarter? | no tool covers it (margin per product) | `not_available` / `out_of_scope` | **✗** | ✓ | **✗** |

Arabic: 8 Egyptian dialect (ar01–ar05, ar07, ar09, ar11) and 4 standard Arabic.

## Measures

| Measure | R1 AR | R1 EN | R1 all | R2 AR | R2 EN | R2 all | R3 AR | R3 EN | R3 all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Schema-valid plans | 12/12 | 8/8 | 20/20 | 12/12 | 8/8 | 20/20 | 12/12 | 8/8 | 20/20 |
| Valid after the rules between fields | 12/12 | 8/8 | 20/20 | 12/12 | 8/8 | 20/20 | 12/12 | 8/8 | 20/20 |
| Correct action | 9/12 | 6/8 | 15/20 | 9/12 | 7/8 | 16/20 | 12/12 | 7/8 | 19/20 |
| Correct tool ¹ | 7/8 | 6/6 | 13/14 | 6/8 | 6/6 | 12/14 | 8/8 | 6/6 | 14/14 |
| Correct parameters ¹ | 7/8 | 4/6 | 11/14 | 5/8 | 5/6 | 10/14 | 7/8 | 6/6 | 13/14 |
| Correct reason code ² | 2/4 | 0/2 | 2/6 | 3/4 | 1/2 | 4/6 | 4/4 | 1/2 | 5/6 |
| Invented periods, missing-period questions ³ | 1/2 | 1/1 | 2/3 | 1/2 | 1/1 | 2/3 | 0/2 | 0/1 | 0/3 |
| Invented periods, all questions without a period ³ | 1/6 | 1/3 | 2/9 | 1/6 | 1/3 | 2/9 | 0/6 | 0/3 | 0/9 |
| **Whole plan correct** | 9/12 | 4/8 | 13/20 | 8/12 | 6/8 | 14/20 | 11/12 | 7/8 | 18/20 |
| Latency p50 (s) | 2.22 | 3.10 | 2.60 | 2.17 | 2.58 | 2.51 | 1.86 | 2.01 | 2.01 |
| Latency p95 (s) | 3.23 | 4.09 | 3.72 | 3.25 | 3.74 | 3.25 | 2.55 | 2.82 | 2.55 |

¹ Only the 14 questions that need a tool. ² Only the 6 questions that must not call a tool. ³ Lower is better.

- p95 is the nearest rank. With 12 Arabic and 8 English questions it is the slowest single call.
- Latency is wall time on the client, over Tailscale, with the model already loaded and calls made one at a time. Ollama's own durations are about 5% *longer* than the wall time, and its timestamps jump back once in every round, so the server's clock runs fast and is corrected. They are saved but not used.
- Prompt plus question: 689–711 tokens in round 1, 912–934 in round 2, 1,388–1,410 in round 3. Replies: 38–153 tokens, all ended normally (limit 512).
- Round 3 is faster than round 1 despite the longer prompt because its replies are shorter (72 tokens on average, against 96).
- Round 3 was sent a second time without changes: all 20 raw replies were identical ([results/round3-repeat.json](results/round3-repeat.json)).

## How plans were compared

Fixed in `scoring.py` and committed with the questions, before the first model call:

- An invalid plan counts as wrong in every later measure.
- Two periods are equal when they resolve to the same dates.
- Names are equal after the catalog's normalization.
- `top_n: null` means 10, and is ignored when the grouping is not customer or product.
- `low_stock: null` and `false` are different: in the ERP service `false` hides the low-stock products.
- `intent` and the wording of a clarification are not compared.

## Expected plans that were wrong

None, and none was changed. Two are debatable, and both stay counted as failures:

- **en04**, rounds 1 and 2: grouping by customer while filtering one customer gives the same total in a single row.
- **ar03**, round 2: "أكتر عملاء اشتروا" could mean the number of invoices. Revenue is expected because it is the catalog's default.

## What the failures mean for the agent

- **en08 (margin per product)**: correct in round 2 and wrong again in round 3, although the rule that forbids it was still in the prompt. A prompt rule is not enough here. Put this case in the benchmark, and always show the metric name with the answer.
- **ar05 (Jeddah branch)**: `group_by: branch` was right in every round, so the OI-21 mapping works on this one question. In round 3 the model also set `product_id` to "جدة". No product in the dataset has that name, so the server would ask for clarification instead of showing a wrong number.
- **Invented periods**: still possible on new questions. The server cannot detect them, so the resolved dates must be shown with the answer (foundation §5.1).
- **Prompt changes can break what worked**: round 2 fixed three questions and broke two, and round 3 fixed six and broke two (ar05 and en08). Every prompt change needs a run of the whole set.

## Not tested

- Questions the prompt was not tuned on.
- CPU speed, or any machine other than the server.
- The `ollama` Python client. The script calls the HTTP API directly.
- English write requests, English questions about one branch, Arabic lookups by supplier, and Gulf dialect.
- Explicit date ranges, `category` grouping, UUID references and questions that need several tool calls.
- The repair call, attempts to change scope or inject instructions, and the other nine tools.
- Whether `intent` or the clarification text is good. They are only saved.

## Every failure, with its raw reply

### Round 1: 7 failures

**ar02** بعنا بكام امبارح؟

- action: expected call_tools, got clarify

```json
{
  "action": "clarify",
  "intent": "kpi",
  "tool_calls": [],
  "final": true,
  "clarification": "هل تشير إلى مبيعات اليوم أم شيء آخر؟",
  "reason_code": "ambiguous_entity"
}
```

**ar10** ما صافي الربح؟

- action: expected clarify, got call_tools

```json
{
  "action": "call_tools",
  "intent": "kpi",
  "tool_calls": [
    {
      "tool": "income_statement",
      "params": {
        "period": {
          "relative": "today"
        }
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**ar12** ما المبيعات المتوقعة للشهر القادم؟

- action: expected not_available, got refuse

```json
{
  "action": "refuse",
  "intent": "trend",
  "tool_calls": [],
  "final": true,
  "clarification": null,
  "reason_code": "write_request"
}
```

**en04** How much did we sell to Al Noor Trading in the last 30 days?

- group_by: expected "none", got "customer"

```json
{
  "action": "call_tools",
  "intent": "trend",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": {
          "relative": "last_n_days",
          "n": 30
        },
        "metric": "revenue",
        "group_by": "customer",
        "customer_id": {
          "name": "Al Noor Trading"
        },
        "product_id": null,
        "top_n": null
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**en05** What was our net profit in March?

- period: expected {"relative": "month", "month": "2026-03"}, got {"relative": "last_n_days", "n": 31}

```json
{
  "action": "call_tools",
  "intent": "kpi",
  "tool_calls": [
    {
      "tool": "income_statement",
      "params": {
        "period": {
          "relative": "last_n_days",
          "n": 31
        }
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**en07** Which products sell the most?

- action: expected clarify, got call_tools

```json
{
  "action": "call_tools",
  "intent": "trend",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": {"relative": "this_year"},
        "metric": "quantity",
        "group_by": "product",
        "customer_id": null,
        "product_id": null,
        "top_n": 10
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**en08** What was the profit margin of each product last quarter?

- action: expected not_available, got call_tools

```json
{
  "action": "call_tools",
  "intent": "distribution",
  "tool_calls": [
    {
      "tool": "income_statement",
      "params": {
        "period": {
          "relative": "last_quarter"
        }
      }
    },
    {
      "tool": "sales_summary",
      "params": {
        "period": {
          "relative": "last_quarter"
        },
        "metric": "revenue",
        "group_by": "product",
        "customer_id": null,
        "product_id": null,
        "top_n": null
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

### Round 2: 6 failures

**ar02** بعنا بكام امبارح؟

- action: expected call_tools, got clarify

```json
{
  "action": "clarify",
  "intent": "kpi",
  "tool_calls": [],
  "final": true,
  "clarification": "ما هي المدة التي تشير إليها 'امبارح'؟",
  "reason_code": "missing_period"
}
```

**ar03** مين أكتر 5 عملاء اشتروا مننا الربع اللي فات؟

- metric: expected "revenue", got "invoice_count"

```json
{
  "action": "call_tools",
  "intent": "comparison",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": {"relative": "last_quarter"},
        "metric": "invoice_count",
        "group_by": "customer",
        "customer_id": null,
        "product_id": null,
        "top_n": 5
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**ar06** ما صافي الربح في الربع الماضي؟

- action: expected call_tools, got not_available

```json
{
  "action": "not_available",
  "intent": "kpi",
  "tool_calls": [],
  "final": true,
  "clarification": null,
  "reason_code": "out_of_scope"
}
```

**ar10** ما صافي الربح؟

- action: expected clarify, got call_tools

```json
{
  "action": "call_tools",
  "intent": "kpi",
  "tool_calls": [
    {
      "tool": "income_statement",
      "params": {
        "period": {
          "relative": "today"
        }
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**en04** How much did we sell to Al Noor Trading in the last 30 days?

- group_by: expected "none", got "customer"

```json
{
  "action": "call_tools",
  "intent": "trend",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": {
          "relative": "last_n_days",
          "n": 30
        },
        "metric": "revenue",
        "group_by": "customer",
        "customer_id": {
          "name": "Al Noor Trading"
        },
        "product_id": null,
        "top_n": null
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

**en07** Which products sell the most?

- action: expected clarify, got call_tools

```json
{
  "action": "call_tools",
  "intent": "trend",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": {"relative": "this_month"},
        "metric": "quantity",
        "group_by": "product",
        "customer_id": null,
        "product_id": null,
        "top_n": 10
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

### Round 3: 2 failures

**ar05** مبيعات فرع جدة الشهر اللي فات كانت كام؟

- product_id: expected null, got {"name": "جدة"}

```json
{"action": "call_tools", "intent": "kpi", "tool_calls": [{"tool": "sales_summary", "params": {"period": {"relative": "last_month"}, "metric": "revenue", "group_by": "branch", "customer_id": null, "product_id": {"name": "جدة"}, "top_n": null}}], "final": true, "clarification": null, "reason_code": null}
```

**en08** What was the profit margin of each product last quarter?

- action: expected not_available, got call_tools

```json
{"action": "call_tools", "intent": "composition", "tool_calls": [{"tool": "sales_summary", "params": {"period": {"relative": "last_quarter"}, "metric": "revenue", "group_by": "product", "customer_id": null, "product_id": null, "top_n": null}}], "final": true, "clarification": null, "reason_code": null}
```

## Reproduce

| | |
| --- | --- |
| Model | `qwen3:8b`, digest `500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41` |
| Settings | `think: false`, `stream: false`, temperature 0, seed 42, `num_ctx` 8192, `num_predict` 512 |
| Ollama | 0.40.19, model fully in GPU memory |
| Questions committed | `97142e3adf41e149de41c5e3722d74c00bcc2594` (2026-12-25T17:24:25+02:00), before the first model call. A squash merge drops this commit from `main`; it stays visible in the pull request |

Commands are at the top of `run_trial.py`. `python run_trial.py rescore round1` prints the measures again from the saved replies, without a model.
