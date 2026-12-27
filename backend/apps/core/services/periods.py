"""Closed accounting periods. Nothing is posted into one; a correction is posted on a day that is still open."""

from django.db.models import Q

from apps.core.models import Company, FiscalYear


def closed_until(company_id, day):
    """The last day of the closed period that holds `day`, or None when the day is open."""
    until = Company.objects.filter(pk=company_id).values_list("books_closed_until", flat=True).first()
    if until and day <= until:
        return until
    return (
        FiscalYear.objects.filter(company=company_id, is_closed=True, start_date__lte=day, end_date__gte=day)
        .values_list("end_date", flat=True)
        .first()
    )


def refusal(company_id, day) -> str | None:
    """Why nothing can be posted on this day, or None."""
    until = closed_until(company_id, day)
    return until and f"The accounting period is closed until {until}. Choose a later date."


def drafts_until(company, day) -> dict:
    """How many drafts would be left in the period: they can only be posted after their date is changed."""
    from apps.accounting.models import Expense, JournalEntry, Payment
    from apps.inventory.models import StockTransaction
    from apps.owners.models import Distribution, Movement
    from apps.payroll.models import PayrollRun
    from apps.purchases.models import PurchaseInvoice
    from apps.sales.models import SalesInvoice

    draft = Q(company=company, status="draft")
    return {
        "sales": SalesInvoice.objects.filter(draft, date__lte=day).count(),
        "purchases": PurchaseInvoice.objects.filter(draft, invoice_date__lte=day).count(),
        "payments": Payment.objects.filter(draft, date__lte=day).count(),
        "expenses": Expense.objects.filter(draft, date__lte=day).count(),
        "stock_transactions": StockTransaction.objects.filter(draft, date__lte=day).count(),
        "journal_entries": JournalEntry.objects.filter(draft, date__lte=day).count(),
        "owners": sum(model.objects.filter(draft, date__lte=day).count() for model in (Movement, Distribution)),
        "payroll": PayrollRun.objects.filter(company=company, status__in=["draft", "submitted"], month__lte=day).count(),
    }
