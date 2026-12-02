# 0001. Local LLM model for Arabic on CPU

Date: 2026-12-01
Status: Accepted (default model; final pick after the Week 4 bake-off)
Deciders: Ahmed Alaa (Team Leader), for team review
Related: [SRS](../02-requirements/srs.md) open item 1 · Proposal D2, D12 · NFR-07, NFR-10, NFR-12 · [Architecture](../04-design/architecture.md)

## Context

The analytics agent uses an LLM for two jobs:

1. **Planning**: turn an Arabic or English question into a schema-valid plan (tool name and parameters, or clarify / refuse / not available). See [ADR-0003](0003-structured-output.md).
2. **Explaining**: write a 2–4 sentence answer in the question's language, using only the facts (FR-22, FR-13).

Constraints:

- D2: a local Ollama model is used for development and **all** evaluation runs. A cloud model is only a demo fallback and only with synthetic data.
- NFR-12: the demo must run without a GPU. NFR-07: 60 s per LLM call, 120 s per question.
- The users are Arabic-first, often writing in Egyptian or Gulf dialect and mixing in English product names.
- The existing document RAG uses `llama3` (hardcoded in `backend/apps/ai_assistant/services/qa_service.py`). Llama 3 8B handles Arabic poorly, so it is not a good default here. The RAG app is not changed (C-5).

Picking a model on reputation alone would be a weak, untestable claim in the thesis. The choice must be measured on our own task and hardware.

## Decision

1. **Default model until the bake-off: `qwen3:8b`**, Q4_K_M quantization, thinking mode **off** (`think: false`), temperature 0, fixed seed, `num_ctx` 8192.
2. **Bake-off in Week 4**, once the agent loop runs end to end, with this shortlist:

   | Candidate | Why it is on the list | Approx. RAM (Q4) |
   | --- | --- | --- |
   | `qwen3:8b` | Strong multilingual model with Arabic among its trained languages; reliable JSON output | ~5–6 GB |
   | `qwen3:4b` | Fast fallback for weak examiner machines | ~3 GB |
   | `gemma3:12b` | Strong multilingual prose; tests whether a larger model improves Arabic explanations | ~8–9 GB |
   | `qwen3:30b-a3b` | MoE with ~3B active parameters: larger-model quality at small-model speed on CPU, if RAM allows | ~18–20 GB |
   | *(optional)* an Arabic-centric model such as ALLaM-7B | Only if a maintained GGUF build runs in Ollama | ~5 GB |

   Before the bake-off, check the Ollama library for newer versions of these families (this list reflects the landscape as of mid-2026).
3. **Bake-off protocol** (results go into the evaluation chapter as a model-selection experiment):
   - 20 draft benchmark items (10 Arabic, 10 English), covering single-step, multi-step, clarification and refusal.
   - Same prompts, same JSON Schema, same settings for every model. Run on the reference demo machine, with CPU, RAM and OS recorded (D12).
   - Measure: schema-valid plan rate; tool-selection accuracy; parameter accuracy; Arabic explanation quality (1–5 rubric, two raters); grounding-check pass rate (FR-13); plan and explanation latency p50/p95; peak RAM.
4. **Selection rule**, fixed before running so the choice is not post hoc:
   - Discard any model whose p95 question latency exceeds 120 s or which does not fit in the demo machine's RAM.
   - Among the rest, pick the **smallest** model that is within 5 percentage points of the best tool-selection accuracy and scores at least 4/5 on the Arabic rubric.
5. **Pinning**: the chosen model is pinned by tag **and digest**. `model_name` and `model_digest` are stored on every trace (FR-24, NFR-10). Changing the model after the benchmark freeze requires a new ADR and a full re-run.
6. One model is used for both planning and explaining. Two models would double load time and RAM for an uncertain gain.

## Consequences

**Positive**

- The model choice becomes evidence in the thesis, not an assumption.
- Qwen3's thinking can be turned off, which keeps CPU latency within budget.
- The 4B fallback gives a known way out if the examiners' hardware is weak.

**Negative / risks**

- On CPU, every LLM call is likely to take 10–30 s. A multi-step question can come close to the 120 s budget. Mitigations, detailed in the architecture: entity resolution in the validator (one less LLM round trip), a stable prompt prefix so Ollama reuses its KV cache, and a short tool-catalog prompt.
- Ollama inside Docker on macOS has no Metal GPU access. During development on a Mac, run Ollama natively and point `OLLAMA_HOST` at it. The Compose demo will be CPU-only and slower, which is acceptable under NFR-12.
- The default context window in Ollama is too small for the prompt plus the schema, so `num_ctx` must be set explicitly.

**Follow-ups**

- Week 4: run the bake-off and append an *Outcome* section here. If the default changes, add a new ADR that supersedes this one.
