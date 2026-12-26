"""What the model may write. It is untrusted input: the shape is enforced by the grammar, everything else by the validator."""

from datetime import date
from typing import Annotated, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

SIMPLE_PERIODS = ("today", "yesterday", "this_month", "this_quarter", "this_year", "last_month", "last_quarter", "last_year")

Action = Literal["call_tools", "clarify", "refuse", "not_available", "answer"]
Intent = Literal["kpi", "trend", "comparison", "composition", "distribution", "table"]
ReasonCode = Literal["missing_period", "ambiguous_entity", "unknown_metric", "write_request", "out_of_scope"]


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
            raise ValueError("start_date must be on or before end_date")
        return self


Period = Union[SimplePeriod, LastNDays, MonthPeriod, ExplicitPeriod]


class NameRef(Strict):
    name: Annotated[str, Field(min_length=1, max_length=100)]


class IdRef(Strict):
    id: UUID


EntityRef = Union[NameRef, IdRef]
TopN = Optional[Annotated[int, Field(ge=1, le=50)]]


class Envelope(Strict):
    """A plan with the parameters still unread, so that a permission is checked before they are (foundation §5.2)."""

    action: Action
    intent: Intent
    tool_calls: list[dict]
    final: bool = True
    clarification: Optional[str] = None
    reason_code: Optional[ReasonCode] = None
