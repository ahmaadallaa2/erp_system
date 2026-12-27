"""Figures of the dashboards. Every query is limited to the user's company and branch."""

from decimal import Decimal

from django.db.models import Count, F, Q, Sum

from apps.accounting.models.payment import Payment
from apps.core.models.pricing import DUE, NET, UNPAID
from apps.core.services.clock import dashboard_today
from apps.core.services.due_dates import overdue
from apps.inventory.models.stock_balance import StockBalance
from apps.inventory.models.stock_transaction import StockTransaction
from apps.inventory.services.transfer_requests import waiting_for
from apps.owners.services import waiting as owners_waiting
from apps.payroll.services import waiting as payroll_waiting
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.sales.models.sales_invoice import SalesInvoice
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch

ZERO = Decimal("0.00")
LATEST = 10
LATEST_DRAFTS = 5


def _scoped(queryset, user, *branch_paths):
    return scope_queryset_to_user_branch(queryset.filter(company=user.company), user, *branch_paths)


def _sum(queryset, field):
    return queryset.aggregate(total=Sum(field))["total"] or ZERO


def _receivable(user, sales_total):
    return sales_total - _settled(user, "inbound", "outbound")


def _payable(user, purchases_total):
    return purchases_total - _settled(user, "outbound", "inbound")


def _settled(user, paid, refunded):
    """What customers or suppliers were paid with, less what was refunded."""
    payments = _scoped(Payment.objects.filter(status="posted"), user, "branch_id")
    return _sum(payments.filter(payment_type=paid, is_refund=False), "amount") - _sum(
        payments.filter(payment_type=refunded, is_refund=True), "amount"
    )


def _posted_total(model, user):
    return _sum(_scoped(model.objects.filter(status="posted"), user, "branch_id"), F("total_amount") - F("returned_amount"))


def _net_total(model, user):
    """Sales or purchases without VAT; what partners owe is with it."""
    return _sum(_scoped(model.objects.filter(status="posted"), user, "branch_id"), NET)


def low_stock(balances):
    return balances.exclude(reorder_point__isnull=True).filter(quantity__lte=F("reorder_point"))


def dashboard_summary(user):
    """All-time totals of posted documents (GET /api/dashboard/summary/)."""
    total_sales = _posted_total(SalesInvoice, user)
    total_purchases = _posted_total(PurchaseInvoice, user)
    balances = _scoped(StockBalance.objects.all(), user, "warehouse__branch_id")

    return {
        "total_sales": _net_total(SalesInvoice, user),
        "total_purchases": _net_total(PurchaseInvoice, user),
        "inventory_items": balances.aggregate(total=Count("product", distinct=True))["total"] or 0,
        "inventory_quantity": _sum(balances, "quantity"),
        "customers_receivable": _receivable(user, total_sales),
        "suppliers_payable": _payable(user, total_purchases),
        "low_stock_products": low_stock(balances).count(),
    }


def _invoice_rows(queryset, date_field, partner_field, limit):
    rows = queryset.select_related(partner_field).order_by(f"-{date_field}", "-created_at")[:limit]
    return [
        {
            "id": invoice.id,
            "number": invoice.invoice_number,
            "date": getattr(invoice, date_field),
            "partner_name": getattr(invoice, partner_field).name,
            "status": invoice.status,
            "total_amount": invoice.total_amount,
        }
        for invoice in rows
    ]


def _invoice_section(user, model, date_field, partner_field, month_start, today):
    invoices = _scoped(model.objects.all(), user, "branch_id")
    drafts = invoices.filter(status="draft")
    posted = invoices.filter(status="posted")
    unpaid = posted.filter(UNPAID).aggregate(count=Count("id"), total=Sum(DUE))
    this_month = {f"{date_field}__gte": month_start, f"{date_field}__lte": today}

    return {
        "posted_total": _sum(posted, NET),
        "month_total": _sum(posted.filter(**this_month), NET),
        "unpaid_count": unpaid["count"],
        "unpaid_total": unpaid["total"] or ZERO,
        "overdue_count": overdue(posted, today).count(),
        "draft_count": drafts.count(),
        "latest_drafts": _invoice_rows(drafts, date_field, partner_field, LATEST_DRAFTS),
        "latest": _invoice_rows(invoices, date_field, partner_field, LATEST),
    }


def _inventory_section(user):
    balances = _scoped(StockBalance.objects.all(), user, "warehouse__branch_id")
    return {
        "items": balances.aggregate(total=Count("product", distinct=True))["total"] or 0,
        "low_stock_count": low_stock(balances).count(),
        "out_of_stock_count": balances.filter(quantity__lte=0).count(),
    }


def _stock_transactions_section(user):
    transactions = _scoped(
        StockTransaction.objects.all(),
        user,
        "source_warehouse__branch_id",
        "destination_warehouse__branch_id",
    )
    return {"draft_count": transactions.filter(status="draft").count()}


def _transfer_requests_section(user):
    return {"waiting_count": waiting_for(user).count()}


def _owners_section(user):
    return {"waiting_count": owners_waiting(user.company)}


def _payments_section(user, month_start, today):
    payments = _scoped(Payment.objects.all(), user, "branch_id")
    month = payments.filter(status="posted", date__gte=month_start, date__lte=today).aggregate(
        inbound=Sum("amount", filter=Q(payment_type="inbound")),
        outbound=Sum("amount", filter=Q(payment_type="outbound")),
    )
    return {
        "draft_count": payments.filter(status="draft").count(),
        "month_inbound": month["inbound"] or ZERO,
        "month_outbound": month["outbound"] or ZERO,
        "customers_receivable": _receivable(user, _posted_total(SalesInvoice, user)),
        "suppliers_payable": _payable(user, _posted_total(PurchaseInvoice, user)),
    }


def role_dashboard(user, today=None):
    """The sections the user may read; a section without permission is None.

    The section follows the view action of its records, so the dashboard never
    shows a figure of a list the user cannot open.
    """
    today = today or dashboard_today()
    month_start = today.replace(day=1)

    def section(action, build, *args):
        return build(user, *args) if has_erp_action_permission(user, action) else None

    return {
        "as_of": today,
        "sales": section(
            "sales.invoice.view", _invoice_section, SalesInvoice, "date", "customer", month_start, today
        ),
        "purchases": section(
            "purchases.invoice.view",
            _invoice_section,
            PurchaseInvoice,
            "invoice_date",
            "supplier",
            month_start,
            today,
        ),
        "inventory": section("inventory.stock_balance.view", _inventory_section),
        "stock_transactions": section("inventory.stock_transaction.view", _stock_transactions_section),
        "transfer_requests": section("inventory.transfer_request.view", _transfer_requests_section),
        "payments": section("accounting.payment.view", _payments_section, month_start, today),
        "owners": section("owners.movement.approve", _owners_section),
        "payroll": section("payroll.advance.view", payroll_waiting),
    }
