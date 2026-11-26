"""Execute validated, allowlisted analytics tools (read-only)."""

from __future__ import annotations

from decimal import Decimal

from django.db.models import Count, F, Sum
from django.db.models.functions import TruncMonth
from rest_framework.exceptions import NotFound, ValidationError

from apps.accounting.models.account import Account
from apps.accounting.models.payment import Payment
from apps.accounting.services.reports import (
    FinancialReportService,
    GeneralLedgerReportService,
)
from apps.analytics_agent.services.forecasting import (
    ForecastNotAvailable,
    run_sales_forecast,
)
from apps.analytics_agent.services.json_utils import json_safe
from apps.inventory.models.product import Product
from apps.inventory.models.stock_balance import StockBalance
from apps.inventory.models.warehouse import Warehouse
from apps.inventory.services.reports import (
    ProductMovementHistoryReportService,
    WarehouseBalanceReportService,
)
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.sales.models.sales_invoice import SalesInvoice
from apps.users.roles import scope_queryset_to_user_branch

from .validators import resolve_report_branch


def _sum_amount(queryset, field_name):
    total = queryset.aggregate(total=Sum(field_name))["total"] or Decimal("0.00")
    return Decimal(total).quantize(Decimal("0.01"))


def execute_dashboard_summary(user, **_params):
    company = user.company
    sales = scope_queryset_to_user_branch(
        SalesInvoice.objects.filter(company=company, status="posted", is_deleted=False),
        user,
        "branch_id",
    )
    purchases = scope_queryset_to_user_branch(
        PurchaseInvoice.objects.filter(
            company=company, status="posted", is_deleted=False
        ),
        user,
        "branch_id",
    )
    inbound = scope_queryset_to_user_branch(
        Payment.objects.filter(
            company=company,
            status="posted",
            payment_type="inbound",
            is_deleted=False,
        ),
        user,
        "branch_id",
    )
    outbound = scope_queryset_to_user_branch(
        Payment.objects.filter(
            company=company,
            status="posted",
            payment_type="outbound",
            is_deleted=False,
        ),
        user,
        "branch_id",
    )
    stock_balances = scope_queryset_to_user_branch(
        StockBalance.objects.filter(company=company),
        user,
        "warehouse__branch_id",
    )

    total_sales = _sum_amount(sales, "total_amount")
    total_purchases = _sum_amount(purchases, "total_amount")
    inbound_payments = _sum_amount(inbound, "amount")
    outbound_payments = _sum_amount(outbound, "amount")

    return {
        "total_sales": total_sales,
        "total_purchases": total_purchases,
        "inventory_items": stock_balances.aggregate(
            total=Count("product", distinct=True)
        )["total"]
        or 0,
        "inventory_quantity": _sum_amount(stock_balances, "quantity"),
        "customers_receivable": total_sales - inbound_payments,
        "suppliers_payable": total_purchases - outbound_payments,
        "low_stock_products": stock_balances.exclude(reorder_point__isnull=True)
        .filter(quantity__lte=F("reorder_point"))
        .count(),
    }


def _get_company_product(user, product_id):
    if product_id is None:
        return None
    try:
        return Product.objects.get(
            id=product_id, company=user.company, is_deleted=False
        )
    except Product.DoesNotExist as exc:
        raise NotFound("Product not found in your company.") from exc


def _get_company_warehouse(user, warehouse_id):
    if warehouse_id is None:
        return None
    try:
        return Warehouse.objects.get(
            id=warehouse_id, company=user.company, is_deleted=False
        )
    except Warehouse.DoesNotExist as exc:
        raise NotFound("Warehouse not found in your company.") from exc


def execute_inventory_warehouse_balances(user, **params):
    branch = resolve_report_branch(user)
    rows = WarehouseBalanceReportService.rows(
        company=user.company,
        branch=branch,
        warehouse=_get_company_warehouse(user, params.get("warehouse_id")),
        product=_get_company_product(user, params.get("product_id")),
        low_stock=params.get("low_stock"),
    )
    return {"rows": rows, "count": len(rows)}


def execute_inventory_product_movements(user, **params):
    branch = resolve_report_branch(user)
    rows = ProductMovementHistoryReportService.rows(
        company=user.company,
        branch=branch,
        product=_get_company_product(user, params.get("product_id")),
        warehouse=_get_company_warehouse(user, params.get("warehouse_id")),
        start_date=params.get("start_date"),
        end_date=params.get("end_date"),
        transaction_type=params.get("transaction_type"),
    )
    return {"rows": rows, "count": len(rows)}


def execute_sales_invoices_summary(user, **params):
    qs = SalesInvoice.objects.filter(
        company=user.company,
        status="posted",
        is_deleted=False,
    )
    qs = scope_queryset_to_user_branch(qs, user, "branch_id")

    start_date = params.get("start_date")
    end_date = params.get("end_date")
    if start_date:
        qs = qs.filter(date__gte=start_date)
    if end_date:
        qs = qs.filter(date__lte=end_date)

    group_by = params.get("group_by", "none") or "none"
    top_n = params.get("top_n", 10)

    total = _sum_amount(qs, "total_amount")
    invoice_count = qs.count()

    result = {
        "filters": {
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
            "group_by": group_by,
            "status": "posted",
        },
        "invoice_count": invoice_count,
        "total_sales": total,
        "rows": [],
    }

    if group_by == "customer":
        grouped = (
            qs.values("customer_id", "customer__name")
            .annotate(total=Sum("total_amount"), invoices=Count("id"))
            .order_by("-total")
        )
        if top_n:
            grouped = grouped[:top_n]
        result["rows"] = [
            {
                "customer_id": row["customer_id"],
                "customer_name": row["customer__name"],
                "total": Decimal(row["total"] or 0).quantize(Decimal("0.01")),
                "invoices": row["invoices"],
            }
            for row in grouped
        ]
    elif group_by == "month":
        grouped = (
            qs.annotate(month=TruncMonth("date"))
            .values("month")
            .annotate(total=Sum("total_amount"), invoices=Count("id"))
            .order_by("month")
        )
        result["rows"] = [
            {
                "month": row["month"].date().isoformat() if row["month"] else None,
                "total": Decimal(row["total"] or 0).quantize(Decimal("0.01")),
                "invoices": row["invoices"],
            }
            for row in grouped
        ]
    elif group_by != "none":
        raise ValidationError({"group_by": "Unsupported group_by value."})

    return result


def execute_financial_income_statement(user, **params):
    branch = resolve_report_branch(user)
    return FinancialReportService.income_statement(
        company=user.company,
        branch=branch,
        start_date=params.get("start_date"),
        end_date=params.get("end_date"),
    )


def execute_financial_trial_balance(user, **params):
    branch = resolve_report_branch(user)
    return FinancialReportService.trial_balance(
        company=user.company,
        branch=branch,
        start_date=params.get("start_date"),
        end_date=params.get("end_date"),
    )


def execute_financial_balance_sheet(user, **params):
    branch = resolve_report_branch(user)
    return FinancialReportService.balance_sheet(
        company=user.company,
        branch=branch,
        start_date=params.get("start_date"),
        end_date=params.get("end_date"),
    )


def execute_general_ledger(user, **params):
    branch = resolve_report_branch(user)
    account = None
    partner = None
    if params.get("account_id"):
        try:
            account = Account.objects.get(
                id=params["account_id"],
                company=user.company,
                is_deleted=False,
            )
        except Account.DoesNotExist as exc:
            raise NotFound("Account not found in your company.") from exc
    if params.get("partner_id"):
        try:
            partner = Partner.objects.get(
                id=params["partner_id"],
                company=user.company,
                is_deleted=False,
            )
        except Partner.DoesNotExist as exc:
            raise NotFound("Partner not found in your company.") from exc

    rows = GeneralLedgerReportService.rows(
        company=user.company,
        branch=branch,
        account=account,
        partner=partner,
        start_date=params.get("start_date"),
        end_date=params.get("end_date"),
    )
    return {"rows": rows, "count": len(rows)}


def execute_sales_forecast(user, **params):
    try:
        return run_sales_forecast(
            user, horizon_months=params.get("horizon_months", 3)
        )
    except ForecastNotAvailable as exc:
        return {
            "status": "unavailable",
            "production_ready": False,
            "code": exc.code,
            "reason": exc.reason,
            "week_11_gate": (
                "Forecasting is a stretch goal. Enable ANALYTICS_FORECASTING_ENABLED "
                "only after confirming ≥ ANALYTICS_FORECAST_MIN_MONTHS of stable "
                "posted monthly sales. Do not claim production-ready forecasts."
            ),
        }


EXECUTORS = {
    "dashboard_summary": execute_dashboard_summary,
    "inventory_warehouse_balances": execute_inventory_warehouse_balances,
    "inventory_product_movements": execute_inventory_product_movements,
    "sales_invoices_summary": execute_sales_invoices_summary,
    "financial_income_statement": execute_financial_income_statement,
    "financial_trial_balance": execute_financial_trial_balance,
    "financial_balance_sheet": execute_financial_balance_sheet,
    "general_ledger": execute_general_ledger,
    "sales_forecast": execute_sales_forecast,
}


def run_tool(user, tool_name: str, params: dict):
    executor = EXECUTORS.get(tool_name)
    if executor is None:
        raise ValidationError({"tool": f"No executor registered for '{tool_name}'."})
    raw = executor(user, **params)
    return json_safe(raw)
