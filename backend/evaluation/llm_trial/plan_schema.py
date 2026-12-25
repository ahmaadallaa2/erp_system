"""Plan contract of foundation section 5.1 for the four AI-S1 tools (trial only).

The Pydantic models are the strict check. ``union_schema()`` is what is sent to
Ollama as ``format``. In that schema every parameter is required and nullable, so
the model has to write ``null`` explicitly instead of silently leaving a field out.
"""
from datetime import date
from typing import Annotated, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

SIMPLE_PERIODS = (
    "today", "yesterday", "this_month", "this_quarter", "this_year",
    "last_month", "last_quarter", "last_year",
)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class SimplePeriod(Strict):
    relative: Literal[SIMPLE_PERIODS]


class LastNDays(Strict):
    relative: Literal["last_n_days"]
    n: Annotated[int, Field(ge=1, le=366)]


class MonthPeriod(Strict):
    relative: Literal["month"]
    month: Annotated[str, Field(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")]


class ExplicitPeriod(Strict):
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def ordered(self):
        if self.start_date > self.end_date:
            raise ValueError("start_date must be <= end_date")
        return self


Period = Union[SimplePeriod, LastNDays, MonthPeriod, ExplicitPeriod]


class NameRef(Strict):
    name: Annotated[str, Field(min_length=1, max_length=100)]


class IdRef(Strict):
    id: UUID


EntityRef = Union[NameRef, IdRef]


class LookupEntityParams(Strict):
    entity_type: Literal["product", "customer", "supplier", "warehouse", "account"]
    query: Annotated[str, Field(min_length=1, max_length=100)]


class SalesSummaryParams(Strict):
    period: Optional[Period] = None
    metric: Literal["revenue", "quantity", "invoice_count"] = "revenue"
    group_by: Literal["none", "month", "customer", "product", "category", "branch"] = "none"
    customer_id: Optional[EntityRef] = None
    product_id: Optional[EntityRef] = None
    top_n: Optional[Annotated[int, Field(ge=1, le=50)]] = None


class IncomeStatementParams(Strict):
    period: Optional[Period] = None


class WarehouseBalancesParams(Strict):
    warehouse_id: Optional[EntityRef] = None
    product_id: Optional[EntityRef] = None
    low_stock: Optional[bool] = None


class LookupEntityCall(Strict):
    tool: Literal["lookup_entity"]
    params: LookupEntityParams


class SalesSummaryCall(Strict):
    tool: Literal["sales_summary"]
    params: SalesSummaryParams


class IncomeStatementCall(Strict):
    tool: Literal["income_statement"]
    params: IncomeStatementParams


class WarehouseBalancesCall(Strict):
    tool: Literal["warehouse_balances"]
    params: WarehouseBalancesParams


ToolCall = Union[LookupEntityCall, SalesSummaryCall, IncomeStatementCall, WarehouseBalancesCall]

ReasonCode = Literal[
    "missing_period", "ambiguous_entity", "unknown_metric", "write_request", "out_of_scope"
]


class Plan(Strict):
    """Field shapes only: what the grammar can express."""

    action: Literal["call_tools", "clarify", "refuse", "not_available", "answer"]
    intent: Literal["kpi", "trend", "comparison", "composition", "distribution", "table"]
    tool_calls: Annotated[list[ToolCall], Field(max_length=3)]
    final: bool
    clarification: Optional[str]
    reason_code: Optional[ReasonCode]


def rule_errors(plan: Plan) -> list[str]:
    """Rules between fields (foundation 5.1 and 5.2, steps 3 and 4)."""
    errors = []
    if plan.action == "call_tools" and not plan.tool_calls:
        errors.append("call_tools without a tool call")
    if plan.action != "call_tools" and plan.tool_calls:
        errors.append(f"{plan.action} with tool calls")
    if plan.action == "clarify" and not (plan.clarification or "").strip():
        errors.append("clarify without a clarification text")
    if plan.action in ("clarify", "refuse", "not_available") and plan.reason_code is None:
        errors.append(f"{plan.action} without a reason_code")
    if plan.action == "answer":
        errors.append("answer_without_facts")
    if not plan.final:
        errors.append("budget_exceeded (final = false)")
    return errors


def _tidy(node):
    """Drop titles and defaults, and make every property required."""
    if isinstance(node, list):
        return [_tidy(item) for item in node]
    if not isinstance(node, dict):
        return node
    out = {}
    for key, value in node.items():
        if key in ("title", "default", "description") and not isinstance(value, dict):
            continue
        if key in ("properties", "$defs"):
            out[key] = {name: _tidy(sub) for name, sub in value.items()}
        else:
            out[key] = _tidy(value)
    if "properties" in out:
        out["required"] = list(out["properties"])
    return out


def union_schema() -> dict:
    return _tidy(Plan.model_json_schema())
