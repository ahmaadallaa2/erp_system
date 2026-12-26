"""The trust boundary between the model and the ERP (foundation §5)."""

import json
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from apps.analytics_agent.agent.language import asks_about_future, asks_for_profit, mentions_time, same_place
from apps.analytics_agent.checks import SCOPE_KEYS
from apps.analytics_agent.contracts.context import ToolContext
from apps.analytics_agent.contracts.plan import Envelope
from apps.analytics_agent.db import read_only_transaction
from apps.analytics_agent.tools.entities import MAX_CANDIDATES, Entity, by_id, search
from apps.analytics_agent.tools.executor import ResolvedCall
from apps.analytics_agent.tools.periods import resolve_period
from apps.analytics_agent.tools.registry import TOOLS
from apps.core.models.company import Branch

PERIOD_FIELDS = ("period", "as_of")


@dataclass(frozen=True)
class Valid:
    action: str  # call_tools or answer
    intent: str
    final: bool = True
    calls: tuple[ResolvedCall, ...] = ()


@dataclass(frozen=True)
class Repairable:
    """The model may try once more. The errors name fields and rules, never anything from the database."""

    errors: list[str]


@dataclass(frozen=True)
class Terminal:
    outcome: str
    code: str
    prompt: str | None = None  # the model's own question to the user
    candidates: tuple[Entity, ...] = ()
    # Where the open reference stands, so that a chosen candidate can be put in its place.
    where: dict[str, Any] | None = None
    asked: str | None = None  # the name nothing was found for


@dataclass
class Notes:
    """What the server changed or removed, for the trace (FR-09)."""

    items: list[dict] = field(default_factory=list)

    def add(self, kind, **detail):
        self.items.append({"kind": kind, **detail})


def _strip_scope(node, notes, path=""):
    """Company, branch and user are never read from the model. They are removed, not rejected: the rest may be right."""
    if isinstance(node, list):
        return [_strip_scope(item, notes, f"{path}[{i}]") for i, item in enumerate(node)]
    if not isinstance(node, dict):
        return node
    out = {}
    for key, value in node.items():
        if key in SCOPE_KEYS:
            notes.add("scope_key_removed", path=f"{path}.{key}".lstrip("."))
        else:
            out[key] = _strip_scope(value, notes, f"{path}.{key}")
    return out


def _errors(exc: ValidationError, prefix="") -> list[str]:
    seen = []
    for e in exc.errors(include_url=False, include_input=False):
        text = f"{prefix}{'.'.join(str(p) for p in e['loc'])}: {e['msg']}"
        if text not in seen:
            seen.append(text)
    return seen[:8]


def validate(raw: str, *, question: str, ctx: ToolContext, notes: Notes, calls_left: int, deadline: float, has_facts=False, has_context=False):
    try:
        data = json.loads(raw)
    except ValueError:
        return Repairable(["invalid_json: the reply is not complete JSON"])
    if not isinstance(data, dict):
        return Repairable(["invalid_json: the plan must be an object"])
    data = _strip_scope(data, notes)
    try:
        plan = Envelope.model_validate_json(json.dumps(data), strict=True)
    except ValidationError as exc:
        return Repairable(_errors(exc))

    if plan.action == "refuse":
        return Terminal("refused", "write_request")
    if plan.action == "not_available":
        return Terminal("not_available", "out_of_scope")
    if plan.action == "clarify":
        code = plan.reason_code if plan.reason_code in ("missing_period", "ambiguous_entity", "unknown_metric") else "unknown_metric"
        return Terminal("clarification", code, prompt=plan.clarification)
    if plan.action == "answer":
        return Valid("answer", plan.intent) if has_facts else Repairable(["answer_without_facts: call a tool first"])
    if not plan.tool_calls:
        return Repairable(["tool_calls: call_tools needs at least one call"])
    if len(plan.tool_calls) > calls_left:
        return Terminal("failed", "budget_exceeded")

    # All calls are checked before any runs: a plan never runs in part. The most serious result wins.
    results = [_validate_call(i, call, question, ctx, notes, deadline, has_context) for i, call in enumerate(plan.tool_calls)]
    for wanted in (lambda r: isinstance(r, Terminal) and r.outcome in ("refused", "not_available"), lambda r: isinstance(r, Repairable), lambda r: isinstance(r, Terminal)):
        found = next((r for r in results if wanted(r)), None)
        if found:
            return found
    return Valid("call_tools", plan.intent, plan.final, tuple(results))


def _validate_call(index, call, question, ctx, notes, deadline, has_context):
    path = f"tool_calls[{index}]"
    tool = TOOLS.get(call.get("tool")) if isinstance(call.get("tool"), str) else None
    if tool is None or set(call) - {"tool", "params"}:
        return Repairable([f"{path}.tool: unknown tool"])
    raw_params = call.get("params") or {}

    # Permission before parameters: a repair cannot fix a missing role, and its text would describe the tool.
    try:
        model = tool.llm_params.model_validate_json(json.dumps(raw_params), strict=True)
    except ValidationError as exc:
        if not _allowed(tool, ctx, None):
            return Terminal("refused", "permission_denied")
        return Repairable(_errors(exc, f"{path}.params."))
    if not _allowed(tool, ctx, model.model_dump()):
        return Terminal("refused", "permission_denied")

    # Two mistakes the trial showed. The plan is legal, and it answers another question.
    if tool.name in ("sales_summary", "purchases_summary"):
        if asks_for_profit(question):
            notes.add("metric_mismatch", path=path, detail="profit asked, no tool has it per line")
            return Terminal("not_available", "out_of_scope")
    if asks_about_future(question):
        notes.add("metric_mismatch", path=path, detail="future asked")
        return Terminal("not_available", "out_of_scope")

    params = json.loads(model.model_dump_json())
    if "period" in params:
        period = params.pop("period")
        if period and tool.period_required and not has_context and not mentions_time(question):
            notes.add("invented_period", path=path, period=period)
            period = None
        if period is None and tool.period_required:
            if mentions_time(question):
                return Repairable([f"{path}.params.period: the question names a time, so the period cannot be null"])
            return Terminal("clarification", "missing_period")
        params["start_date"], params["end_date"] = resolve_period(period, ctx.today) if period else (None, None)
    if "as_of" in params:
        params["as_of"] = min(resolve_period(params["as_of"], ctx.today)[1], ctx.today) if params["as_of"] else None

    for name, kind in tool.entities.items():
        ref = params[name]
        if ref is None:
            continue
        with read_only_transaction(deadline):
            found = _resolve(kind, ref, ctx.company)
            branch = not found and "name" in ref and _is_branch(ref["name"], ctx.company)
        if len(found) == 1:
            params[name] = found[0]
        elif branch:
            # "Jeddah" as a product: the user asked about a branch, and the answer by branch shows it (OI-21).
            notes.add("branch_as_entity", path=f"{path}.params.{name}", name=ref["name"])
            params[name] = None
            if "group_by" in params and params["group_by"] == "none":
                params["group_by"] = "branch" if "branch" in str(tool.llm_params.model_fields["group_by"].annotation) else "none"
        else:
            return Terminal(
                "clarification",
                "ambiguous_entity" if found else "entity_not_found",
                candidates=tuple(found[:MAX_CANDIDATES]),
                where={"call": index, "param": name} if found else None,
                asked=ref.get("name"),
            )
    problem = tool.problem(params)
    if problem:
        return Terminal("clarification", problem)
    return ResolvedCall(tool, raw_params, params)


def _allowed(tool, ctx, params):
    try:
        return tool.allowed(ctx.user, params)
    except (KeyError, TypeError):  # the parameters are not readable and the permission depends on them
        return True


def _resolve(kind, ref, company) -> list[Entity]:
    if "id" in ref:
        # An id of another company reads like one that does not exist.
        found = by_id(kind, company, ref["id"])
        return [found] if found else []
    return search(kind, company, ref["name"])


def _is_branch(name, company) -> bool:
    return any(same_place(name, branch) for branch in Branch.objects.filter(company=company).values_list("name", flat=True))
