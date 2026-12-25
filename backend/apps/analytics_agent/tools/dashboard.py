from apps.analytics_agent.contracts.facts import Facts, dec
from apps.analytics_agent.contracts.plan import Strict
from apps.analytics_agent.tools.base import Tool
from apps.core.services.dashboard import dashboard_summary


class DashboardSummary(Tool):
    name = "dashboard_summary"
    description = "overall totals of all time: sales, purchases, stock, receivables and payables. It has no parameters and no period."
    required_action = "dashboard.summary.view"
    explained_by_model = False  # five separate figures: nothing to explain that the cards do not show

    class llm_params(Strict):
        pass

    def run(self, ctx, params):
        totals = dashboard_summary(ctx.user)
        money = ("total_sales", "total_purchases", "customers_receivable", "suppliers_payable")
        return Facts(
            shape="scalar",
            values={k: dec(totals[k]) for k in money} | {"low_stock_products": totals["low_stock_products"]},
            row_count=1,
        )
