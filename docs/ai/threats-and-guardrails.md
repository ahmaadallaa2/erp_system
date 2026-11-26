# AI Threats & Guardrails

## Existing RAG

| Threat | Mitigation in code / ops |
| --- | --- |
| Cross-company doc leak | Company FK filter on queryset |
| Prompt injection via document text | System prompt guardrail in QAService (review periodically) |
| Resource exhaustion | Sync CPU work — needs queue for production (**gap**) |
| Hallucinated citations | Citations tied to retrieved chunks; quality **Not Verified** at scale |

## Proposed analytics (NOT IMPLEMENTED)

| Threat | Required control |
| --- | --- |
| Unrestricted SQL | Forbid; use allow-listed tools only |
| Cross-tenant reads | Reuse JWT company scope inside tools |
| Privilege escalation | Enforce same DRF permissions as human UI |
| Numeric hallucination | Explain only from tool JSON; refuse if tools fail |
| Mutating agents | Out of scope for MVP |
