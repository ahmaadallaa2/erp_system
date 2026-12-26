"""The tools the agent may call (tool-catalog.md). An explicit list: adding one is a visible line in a review."""

from apps.analytics_agent.tools.base import Tool
from apps.analytics_agent.tools.dashboard import DashboardSummary
from apps.analytics_agent.tools.finance import BalanceSheet, GeneralLedger, IncomeStatement, TrialBalance
from apps.analytics_agent.tools.invoice_lines import PurchasesSummary, SalesSummary
from apps.analytics_agent.tools.lookup_entity import LookupEntity
from apps.analytics_agent.tools.open_items import OpenPayables, OpenReceivables
from apps.analytics_agent.tools.payments_summary import PaymentsSummary
from apps.analytics_agent.tools.stock import ProductMovements, WarehouseBalances

TOOLS: dict[str, Tool] = {
    tool.name: tool
    for tool in (
        LookupEntity(),
        SalesSummary(),
        PurchasesSummary(),
        OpenReceivables(),
        OpenPayables(),
        PaymentsSummary(),
        IncomeStatement(),
        BalanceSheet(),
        TrialBalance(),
        GeneralLedger(),
        WarehouseBalances(),
        ProductMovements(),
        DashboardSummary(),
    )
}
