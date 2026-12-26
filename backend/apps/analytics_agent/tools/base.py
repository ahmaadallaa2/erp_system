from abc import ABC, abstractmethod
from typing import Any, ClassVar

from pydantic import BaseModel

from apps.analytics_agent.contracts.context import ToolContext
from apps.analytics_agent.contracts.facts import Facts
from apps.users.roles import has_erp_action_permission


class Tool(ABC):
    """One read-only question the ERP can answer. Adding a tool: a file here, a line in registry.py, its words in texts.py."""

    name: ClassVar[str]
    description: ClassVar[str]  # for the model
    param_help: ClassVar[dict[str, str]] = {}
    llm_params: ClassVar[type[BaseModel]]
    # A key of the ERP's ROLE_ACTIONS: the agent never opens figures whose list the user cannot open.
    required_action: ClassVar[str]
    period_required: ClassVar[bool] = False
    entities: ClassVar[dict[str, str]] = {}  # parameter -> kind of record (tools/entities.py)
    explained_by_model: ClassVar[bool] = True  # False: the text of the answer is always the server's own

    def allowed(self, user, params: dict[str, Any]) -> bool:
        return has_erp_action_permission(user, self.required_action)

    def problem(self, params: dict[str, Any]) -> str | None:
        """The reason_code of a question back to the user when the parameters are right but cannot give a readable answer."""
        return None

    @abstractmethod
    def run(self, ctx: ToolContext, params: dict[str, Any]) -> Facts:
        """`params` has every field of llm_params. A period is there as start_date and end_date, a record as an Entity."""
