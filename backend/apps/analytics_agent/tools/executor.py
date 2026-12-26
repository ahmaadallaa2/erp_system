import logging
import time
from dataclasses import dataclass
from typing import Any

from django.db import DatabaseError, OperationalError

from apps.analytics_agent.contracts.context import ToolContext
from apps.analytics_agent.contracts.facts import Facts
from apps.analytics_agent.db import read_only_transaction
from apps.analytics_agent.errors import AgentError, ToolError, ToolTimeout
from apps.analytics_agent.tools.base import Tool

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ResolvedCall:
    tool: Tool
    proposed: dict[str, Any]  # as the model wrote it
    params: dict[str, Any]  # after the server resolved dates and records


def run_tool(ctx: ToolContext, call: ResolvedCall, deadline: float) -> Facts:
    """The only way to run a tool: read-only, with a time limit, and with errors the orchestrator knows."""
    try:
        with read_only_transaction(deadline):
            facts = call.tool.run(ctx, call.params)
    except AgentError:
        raise
    except OperationalError as exc:
        if getattr(exc.__cause__, "pgcode", None) == "57014":  # statement_timeout
            raise ToolTimeout(str(exc)) from exc
        raise ToolError(str(exc)) from exc
    except DatabaseError as exc:
        if getattr(exc.__cause__, "pgcode", None) == "25006":
            logger.error("Tool %s tried to write in a read-only transaction", call.tool.name)
        raise ToolError(str(exc)) from exc
    except Exception as exc:
        logger.exception("Tool %s failed", call.tool.name)
        raise ToolError(f"{type(exc).__name__}: {exc}") from exc
    # PostgreSQL cannot stop a Python loop over the rows of a report.
    if time.monotonic() > deadline:
        raise ToolTimeout("the tool finished after its deadline")
    return facts
