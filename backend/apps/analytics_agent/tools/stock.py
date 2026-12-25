from typing import Literal, Optional

from apps.analytics_agent.contracts.facts import MAX_ROWS, Facts, dec
from apps.analytics_agent.contracts.plan import EntityRef, Period, Strict
from apps.analytics_agent.tools.base import Tool
from apps.inventory.services.reports import ProductMovementHistoryReportService, WarehouseBalanceReportService

_HELP = {
    "warehouse_id": 'filter by one warehouse, as {"name": "..."}, or null',
    "product_id": 'filter by one product, as {"name": "..."}, or null',
}


class WarehouseBalances(Tool):
    name = "warehouse_balances"
    description = "the current stock now. It has no period."
    param_help = {**_HELP, "low_stock": "true for only products at or below the reorder point; null for all products"}
    required_action = "inventory.stock_balance.view"
    entities = {"warehouse_id": "warehouse", "product_id": "product"}
    explained_by_model = False

    class llm_params(Strict):
        warehouse_id: Optional[EntityRef] = None
        product_id: Optional[EntityRef] = None
        low_stock: Optional[bool] = None

    def run(self, ctx, params):
        rows = WarehouseBalanceReportService.rows(
            company=ctx.company,
            warehouse=params["warehouse_id"] and params["warehouse_id"].id,
            product=params["product_id"] and params["product_id"].id,
            low_stock=params["low_stock"],
            branch=ctx.branch,
        )
        return Facts(
            shape="table",
            values={
                "quantity": dec(sum(r["quantity"] for r in rows)),
                "estimated_value": dec(sum(r["estimated_value"] for r in rows)),
                "low_stock_count": sum(r["is_low_stock"] for r in rows),
            },
            rows=[
                {
                    "code": r["product_code"],
                    "label": r["product_name"],
                    "warehouse": r["warehouse_name"],
                    "value": dec(r["quantity"]),
                    "reorder_point": dec(r["reorder_point"]),
                    "is_low_stock": r["is_low_stock"],
                    "estimated_value": dec(r["estimated_value"]),
                }
                for r in rows[:MAX_ROWS]
            ],
            unit="quantity",
            row_count=len(rows),
        )


class ProductMovements(Tool):
    name = "product_movements"
    description = "stock received and issued, document by document."
    param_help = {**_HELP, "transaction_type": "IN, OUT, TRANSFER, or null for all"}
    required_action = "inventory.stock_transaction.view"
    period_required = True
    entities = {"warehouse_id": "warehouse", "product_id": "product"}
    explained_by_model = False

    class llm_params(Strict):
        period: Optional[Period] = None
        warehouse_id: Optional[EntityRef] = None
        product_id: Optional[EntityRef] = None
        transaction_type: Optional[Literal["IN", "OUT", "TRANSFER"]] = None

    def run(self, ctx, params):
        start, end = params["start_date"], params["end_date"]
        rows = ProductMovementHistoryReportService.rows(
            company=ctx.company,
            product=params["product_id"] and params["product_id"].id,
            warehouse=params["warehouse_id"] and _warehouse(ctx, params["warehouse_id"]),
            start_date=start,
            end_date=end,
            transaction_type=params["transaction_type"],
            branch=ctx.branch,
        )
        return Facts(
            shape="table",
            values={"quantity_in": dec(sum(r["quantity_in"] for r in rows)), "quantity_out": dec(sum(r["quantity_out"] for r in rows))},
            rows=[
                {
                    "date": r["date"].isoformat(),
                    "number": r["transaction_number"],
                    "type": r["transaction_type"],
                    "label": r["product_name"],
                    "warehouse": r["warehouse_name"],
                    "quantity_in": dec(r["quantity_in"]),
                    "quantity_out": dec(r["quantity_out"]),
                }
                for r in rows[: -MAX_ROWS - 1 : -1]  # the latest first
            ],
            unit="quantity",
            period=(start, end),
            row_count=len(rows),
            document_count=len({r["transaction_id"] for r in rows}),
        )


def _warehouse(ctx, entity):
    """The report compares warehouse objects."""
    from apps.inventory.models import Warehouse

    return Warehouse.objects.get(company=ctx.company, pk=entity.id)
