"""One question from start to end (architecture §5): plan, check, run, draw, explain, and always a trace."""

import json
import logging
import os
import time
import uuid
from datetime import timezone as dt_timezone

from apps.analytics_agent import texts
from apps.analytics_agent.agent import explain, prompts
from apps.analytics_agent.agent.language import detect_language, names_place
from apps.analytics_agent.agent.llm_client import LLMClient, OllamaClient
from apps.analytics_agent.agent.plan_schema import plan_schema
from apps.analytics_agent.agent.validator import Notes, Repairable, Terminal, Valid, validate
from apps.analytics_agent.conf import AgentConfig, get_config
from apps.analytics_agent.contracts.context import ToolContext, build_context
from apps.analytics_agent.contracts.facts import Facts, canonical, sha256
from apps.analytics_agent.errors import AgentError, LLMError
from apps.analytics_agent.models import AgentTurn, Conversation, ToolCallRecord
from apps.analytics_agent.services.trace_writer import write_turn
from apps.analytics_agent.texts import pick
from apps.analytics_agent.tools.entities import Entity
from apps.analytics_agent.tools.executor import ResolvedCall, run_tool
from apps.core.models.company import Branch
from apps.analytics_agent.viz.planner import Step, build_viz, combine, derive, period_text, share_of

logger = logging.getLogger(__name__)
EXPLAIN_RESERVE_S = 5  # less time than this is not worth another call to the model


class Budget:
    def __init__(self, config: AgentConfig):
        self.config = config
        self.started = time.monotonic()
        self.end = self.started + config.question_timeout_s

    def left(self) -> float:
        return self.end - time.monotonic()

    def tool_deadline(self) -> float:
        return min(time.monotonic() + self.config.tool_timeout_s, self.end)

    def llm_timeout(self) -> float:
        left = min(self.config.llm_timeout_s, self.left())
        if left <= 1:
            raise LLMError("no time left for the model", code="llm_timeout")
        return left


class Asking:
    """The state of one question. `ask()` below is the way in."""

    def __init__(self, user, question, conversation, config, client):
        self.user, self.question, self.conversation = user, question, conversation
        self.config, self.client = config, client
        self.language = detect_language(question)
        self.budget = Budget(config)
        self.notes = Notes()
        self.outputs: list[dict] = []
        self.counters: list[dict] = []
        self.llm_ms = self.tool_ms = 0
        self.ctx: ToolContext | None = None
        self.records: list[ToolCallRecord] = []
        self.results: list[tuple[ResolvedCall, Facts, dict]] = []
        self.turn = AgentTurn(
            conversation=conversation,
            company=user.company,
            user=user,
            question=question,
            language=self.language,
            outcome="failed",
            error_code="internal_error",
            model_name=config.model,
            prompt_version=prompts.PROMPT_VERSION,
            agent_version=os.environ.get("GIT_COMMIT", "") or "unknown",
        )

    # ---- The model ----

    def _chat(self, kind, messages, schema=None):
        started = time.monotonic()
        try:
            reply = self.client.chat(messages, schema=schema, timeout_s=self.budget.llm_timeout())
        finally:
            self.llm_ms += int((time.monotonic() - started) * 1000)
        self.outputs.append({"kind": kind, "text": reply.text})
        self.counters.append({"kind": kind, **reply.counters})
        return reply

    def _history(self) -> list[dict]:
        """The last questions of the conversation with their plans, never their figures (architecture §5.1, step 3)."""
        if self.conversation._state.adding:
            return []
        turns = list(self.conversation.turns.filter(outcome__in=("answered", "clarification")).order_by("-turn_index")[: self.config.context_turns])
        messages = []
        for turn in reversed(turns):
            plan = next((o["text"] for o in reversed(turn.llm_outputs) if o["kind"] in ("plan", "repair")), None)
            if plan:
                messages += [{"role": "user", "content": turn.question}, {"role": "assistant", "content": plan}]
        return messages

    # ---- Plan and run ----

    def _plan(self):
        """Plans until there is a final answer: at most 3 calls to the model, one of them a repair (OI-06)."""
        history = self._history()
        messages = [{"role": "system", "content": prompts.planning_prompt(self.ctx.today)}, *history, {"role": "user", "content": self.question}]
        repaired = False
        kind = "plan"
        for _ in range(self.config.max_plan_calls):
            reply = self._chat(kind, messages, plan_schema())
            result = validate(
                reply.text if reply.complete else "",
                question=self.question,
                ctx=self.ctx,
                notes=self.notes,
                calls_left=self.config.max_tool_calls - len(self.records),
                deadline=self.budget.tool_deadline(),
                has_facts=bool(self.results),
                has_context=bool(history),
            )
            if isinstance(result, Repairable):
                self.notes.add("invalid_plan", errors=result.errors)
                if repaired:
                    # The question names a time and the model finds none, twice: then the user has to say it.
                    if any("the period cannot be null" in e for e in result.errors):
                        return self._clarify(Terminal("clarification", "missing_period"), reply.text)
                    return self._end("failed", "invalid_plan")
                repaired, kind = True, "repair"
                messages += [{"role": "assistant", "content": reply.text}, {"role": "user", "content": prompts.repair_message(result.errors)}]
                continue
            if isinstance(result, Terminal):
                return self._clarify(result, reply.text) if result.outcome == "clarification" else self._end(result.outcome, result.code)
            self.turn.intent = result.intent
            if result.action == "answer":
                return self._answer()
            self._run(result.calls)
            if result.final:
                return self._answer()
            kind = "plan"
            messages += [{"role": "assistant", "content": reply.text}, {"role": "user", "content": prompts.results_message(canonical(self._compact()))}]
        # It wanted one more round. What it has is complete and checked, but not what it said it needed.
        return self._end("failed", "budget_exceeded")

    def _names(self, call) -> tuple[str, ...]:
        """Whose figures these are. One call needs no name: the question has it."""
        return tuple(v.name for v in call.params.values() if isinstance(v, Entity)) if len(self.results) > 1 else ()

    def _compact(self) -> list[dict]:
        return [explain.compact(c.tool.name, c.params, f, d, self.ctx.currency, self._scope(), self.language, self._names(c)) for c, f, d in self.results]

    def _scope(self):
        return {"company": self.ctx.company.name, "branch": self.ctx.branch.name if self.ctx.branch else None}

    def _run(self, calls):
        for call in calls:
            record = ToolCallRecord(
                turn=self.turn,
                seq=len(self.records) + 1,
                tool_name=call.tool.name,
                params_proposed=call.proposed,
                params_resolved=_public_params(call.params),
                status="ok",
            )
            self.records.append(record)
            started = time.monotonic()
            try:
                facts = run_tool(self.ctx, call, self.budget.tool_deadline())
            except AgentError as exc:
                record.status = "timeout" if exc.code == "tool_timeout" else "error"
                record.error_message = str(exc)[:2000]
                raise
            finally:
                record.duration_ms = int((time.monotonic() - started) * 1000)
                self.tool_ms += record.duration_ms
            record.facts = self._stored(call.tool.name, facts)
            record.facts_sha256 = sha256(record.facts)
            record.row_count = facts.row_count
            self.results.append((call, facts, derive(facts) | self._asked_branch(call, facts)))

    def _asked_branch(self, call, facts) -> dict:
        """No tool filters by a branch the model names (OI-21). The answer still starts with the branch of the question."""
        if call.params.get("group_by") != "branch":
            return {}
        rows = [r for r in facts.rows if names_place(self.question, r["label"])]
        if len(rows) != 1 or len(facts.rows) < 2:
            return {}
        share = share_of(rows[0]["value"], facts.values["total"])
        return {"asked_for": {"label": rows[0]["label"], "value": rows[0]["value"]} | ({"share_pct": share} if share else {})}

    def _other_branch(self) -> bool:
        """A user of one branch asked about another one. The figures are of the user's own branch, and the text says so."""
        if self.ctx.branch is None:
            return False
        others = Branch.objects.filter(company=self.ctx.company).exclude(pk=self.ctx.branch.pk).values_list("name", flat=True)
        return any(names_place(self.question, name) for name in others)

    def _stored(self, tool, facts: Facts) -> dict:
        start, end = facts.period or (None, None)
        return {
            "tool": tool,
            "shape": facts.shape,
            "scope": self._scope(),
            "period": {"start_date": start.isoformat() if start else None, "end_date": end.isoformat()} if facts.period else None,
            "currency": self.ctx.currency,
            "timezone": str(self.config.tz),
            "data_as_of": self.ctx.data_as_of.astimezone(dt_timezone.utc).isoformat().replace("+00:00", "Z"),
            "unit": facts.unit,
            "values": facts.values,
            "rows": facts.rows,
            "row_count": facts.row_count,
            "truncated": facts.truncated,
            "document_count": facts.document_count,
            "note": facts.note,
            "previous": facts.previous,
        }

    # ---- Ways to end ----

    def _end(self, outcome, code):
        self.turn.outcome, self.turn.error_code = outcome, code

    def _clarify(self, result: Terminal, plan_text: str):
        """The question back is the server's, or the model's when it has no figure in it and is in the user's language."""
        text = pick(texts.CLARIFY[result.code], self.language).format(name=result.asked or "")
        own = (result.prompt or "").strip()
        if own and len(own) <= 200 and not any(c.isdigit() for c in own) and detect_language(own) == self.language:
            text = own
        self.turn.clarification = {
            "text": text,
            "candidates": [{"id": c.id, "type": c.type, "code": c.code, "name": c.name, "is_active": c.is_active} for c in result.candidates],
            "where": result.where,
            "plan": plan_text,
            "question": self.question,
        }
        self._end("clarification", result.code)

    def _answer(self):
        turn = self.turn
        currency = self.ctx.currency
        specs = [build_viz(c.tool.name, c.params, f, currency, self.language, i, d.get("asked_for")) for i, (c, f, d) in enumerate(self.results, 1)]
        steps = [Step(self._names(c), period_text(f.period, self.language), "asked_for" in d) for c, f, d in self.results]
        turn.viz_spec = combine(specs, self.language, steps)
        turn.derived = {str(i): d for i, (_, _, d) in enumerate(self.results, 1)}
        turn.outcome, turn.error_code = "answered", ""
        turn.answer_text, turn.explanation_source = self._explain(), turn.explanation_source or "template"
        extra = [line for _, facts, _ in self.results for line in explain.limits(facts, self.language)]
        if self._other_branch():
            extra.insert(0, pick(texts.NOTES["own_branch_only"], self.language).format(branch=self.ctx.branch.name))
        turn.answer_text = " ".join([turn.answer_text, *dict.fromkeys(extra)]).strip()

    def _own_text(self, call, facts, derived) -> str:
        text = explain.template(call.tool.name, call.params, facts, derived, self.ctx.currency, self.language)
        names = ("، " if self.language == "ar" else ", ").join(self._names(call))
        return f"{names}: {text}" if names else text

    def _explain(self) -> str:
        own = " ".join(self._own_text(c, f, d) for c, f, d in self.results)
        nothing = all(f.document_count == 0 for _, f, _ in self.results)
        # A named branch is told by the server: the model tends to tell the total instead of the branch that was asked for.
        named = any("asked_for" in d for _, _, d in self.results)
        if nothing or named or not all(c.tool.explained_by_model for c, _, _ in self.results):
            return own
        given = self._compact()
        try:
            if self.budget.left() < EXPLAIN_RESERVE_S:
                raise LLMError("no time left for the text", code="llm_timeout")
            reply = self._chat("explanation", prompts.explain_messages(self.question, json.dumps(given, ensure_ascii=False), self.language))
        except LLMError as exc:
            # The figures are right and complete: the user gets them with the server's own sentences (OI-05).
            self.notes.add("explanation_failed", code=exc.code)
            self.turn.error_code = "explanation_failed"
            return own
        passed, bad = explain.acceptable(reply.text, given, self.language) if reply.complete else (False, [])
        self.turn.grounding_passed, self.turn.ungrounded_numbers = passed, bad or None
        if not passed:
            return own
        self.turn.explanation_source = "llm"
        return " ".join(reply.text.split())

    # ---- A chosen candidate ----

    def _chosen(self, candidate_id: str):
        """Goes on with the plan that was waiting, with the chosen record in it. The model is not asked again."""
        last = self.conversation.turns.order_by("-turn_index").first()
        waiting = last.clarification
        # The page sends the chosen name as the question. The language and the question stay those of the user.
        self.question, self.language = waiting["question"], last.language
        self.turn.language = last.language
        plan = json.loads(waiting["plan"])
        where = waiting["where"]
        plan["tool_calls"][where["call"]]["params"][where["param"]] = {"id": candidate_id}
        text = json.dumps(plan, ensure_ascii=False)
        self.outputs.append({"kind": "plan", "text": text, "chosen": candidate_id})
        result = validate(
            text,
            question=self.question,
            ctx=self.ctx,
            notes=self.notes,
            calls_left=self.config.max_tool_calls,
            deadline=self.budget.tool_deadline(),
            has_context=True,
        )
        if isinstance(result, Valid) and result.action == "call_tools":
            self.turn.intent = result.intent
            self._run(result.calls)
            return self._answer()
        if isinstance(result, Terminal):
            return self._clarify(result, text) if result.outcome == "clarification" else self._end(result.outcome, result.code)
        return self._end("failed", "invalid_plan")

    # ---- Start to end ----

    def go(self, candidate_id=None):
        try:
            self.ctx = build_context(self.user, self.config)
            self.turn.branch = self.ctx.branch
            if candidate_id:
                self._chosen(candidate_id)
            else:
                self._plan()
        except AgentError as exc:
            self._end(exc.outcome, exc.code)
            self.notes.add("stopped", code=exc.code, detail=str(exc)[:500])
        except Exception as exc:
            logger.exception("The agent failed on a question")
            self._end("failed", "internal_error")
            self.notes.add("stopped", code="internal_error", detail=type(exc).__name__)
        if self.turn.outcome == "failed":
            logger.warning("Question %s failed: %s", self.turn.pk, self.turn.error_code)
        self._finish()

    def _finish(self):
        turn = self.turn
        turn.llm_outputs, turn.validation_errors = self.outputs, self.notes.items
        if self.outputs:
            turn.model_digest = self.client.digest()
        turn.timings = {
            "total": int((time.monotonic() - self.budget.started) * 1000),
            "llm": self.llm_ms,
            "tools": self.tool_ms,
            "ollama": self.counters,
        }
        try:
            write_turn(turn, self.records)
        except Exception:
            # An answer nobody can check later breaks FR-24, so its figures are not shown.
            logger.exception("The trace of question %s could not be written", turn.pk)
            turn.turn_index = 0
            turn.viz_spec = turn.clarification = None
            self._end("failed", "trace_write_failed")


def _public_params(params: dict) -> dict:
    """The resolved parameters for the trace and the page: dates as text, a record with its name (contract, E1)."""
    out = {}
    for key, value in params.items():
        if isinstance(value, Entity):
            value = value.as_param()
        elif hasattr(value, "isoformat"):
            value = value.isoformat()
        out[key] = value
    return out


def waiting_candidates(conversation: Conversation) -> set[str]:
    """The records the last turn offered. Only one of these can be chosen (contract, B1)."""
    last = conversation.turns.order_by("-turn_index").first()
    if not last or last.outcome != "clarification" or not (last.clarification or {}).get("where"):
        return set()
    return {c["id"] for c in last.clarification["candidates"]}


def ask(user, question: str, conversation: Conversation | None = None, candidate_id: uuid.UUID | None = None, *, client: LLMClient | None = None, config: AgentConfig | None = None):
    config = config or get_config()
    conversation = conversation or Conversation(company=user.company, user=user)
    asking = Asking(user, question, conversation, config, client or OllamaClient(config))
    asking.go(str(candidate_id) if candidate_id else None)
    return asking.turn, asking.records
