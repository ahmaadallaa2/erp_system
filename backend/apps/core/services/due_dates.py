"""When an invoice has to be paid. An invoice without a due date is never late."""

from apps.core.models.pricing import UNPAID

from .clock import dashboard_today


def overdue(invoices, today=None):
    """The posted invoices whose due date has passed with something still to pay."""
    return invoices.filter(UNPAID, status="posted", due_date__lt=today or dashboard_today())


def is_overdue(invoice, today=None) -> bool:
    return bool(
        invoice.status == "posted"
        and invoice.due_date
        and invoice.due_date < (today or dashboard_today())
        and invoice.amount_due > 0
    )
