from typing import Annotated, Literal

from pydantic import Field

from apps.analytics_agent.contracts.facts import Facts
from apps.analytics_agent.contracts.plan import Strict
from apps.analytics_agent.tools.base import Tool
from apps.analytics_agent.tools.entities import MAX_CANDIDATES, search
from apps.users.roles import has_erp_action_permission

ACTIONS = {
    "product": "inventory.product.view",
    "customer": "partners.partner.view",
    "supplier": "partners.partner.view",
    "warehouse": "inventory.warehouse.view",
    "account": "accounting.account.view",
}


class LookupEntity(Tool):
    name = "lookup_entity"
    description = "check whether a product, customer, supplier, warehouse or account exists."
    param_help = {"entity_type": "product, customer, supplier, warehouse or account", "query": "the name or code from the question"}
    required_action = "partners.partner.view"  # the real check depends on the kind, below
    explained_by_model = False

    class llm_params(Strict):
        entity_type: Literal["product", "customer", "supplier", "warehouse", "account"]
        query: Annotated[str, Field(min_length=1, max_length=100)]

    def allowed(self, user, params):
        return has_erp_action_permission(user, ACTIONS[params["entity_type"]])

    def run(self, ctx, params):
        found = search(params["entity_type"], ctx.company, params["query"])
        return Facts(
            shape="table",
            values={"count": len(found)},
            rows=[{"code": e.code, "name": e.name, "is_active": e.is_active} for e in found[:MAX_CANDIDATES]],
            unit="count",
            row_count=len(found),
        )
