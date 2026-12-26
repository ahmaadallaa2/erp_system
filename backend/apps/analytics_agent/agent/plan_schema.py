"""The JSON Schema sent to Ollama, made from the registry (ADR-0003).

It helps the model to write a plan that can be read. It is never the reason a plan is trusted: a legal value can still be
a wrong one, and the validator checks everything again.
"""

from functools import lru_cache
from typing import Annotated, Literal, Optional, Union

from pydantic import Field, create_model

from apps.analytics_agent.contracts.plan import Action, Intent, ReasonCode, Strict
from apps.analytics_agent.tools.registry import TOOLS

MAX_CALLS = 3


def _tidy(node):
    """Drops titles and defaults, and makes every property required: the model writes null instead of leaving a field out."""
    if isinstance(node, list):
        return [_tidy(item) for item in node]
    if not isinstance(node, dict):
        return node
    out = {}
    for key, value in node.items():
        if key in ("title", "default", "description") and not isinstance(value, dict):
            continue
        out[key] = {name: _tidy(sub) for name, sub in value.items()} if key in ("properties", "$defs") else _tidy(value)
    if "properties" in out:
        out["required"] = list(out["properties"])
    return out


@lru_cache(maxsize=1)
def plan_schema() -> dict:
    calls = tuple(
        # The base class gives each parameter model a name of its own; all of them are called llm_params.
        create_model(f"{name}_call", __base__=Strict, tool=(Literal[name], ...), params=(create_model(f"{name}_params", __base__=tool.llm_params), ...))
        for name, tool in TOOLS.items()
    )
    plan = create_model(
        "Plan",
        __base__=Strict,
        action=(Action, ...),
        intent=(Intent, ...),
        tool_calls=(Annotated[list[Union[calls]], Field(max_length=MAX_CALLS)], ...),
        final=(bool, ...),
        clarification=(Optional[str], ...),
        reason_code=(Optional[ReasonCode], ...),
    )
    return _tidy(plan.model_json_schema())
