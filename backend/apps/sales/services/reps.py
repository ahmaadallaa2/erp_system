"""What sales reps and customers achieved against their targets, and what was collected by rep."""

from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count, F, Q, Sum
from django.db.models.functions import TruncMonth

from apps.accounting.models import Payment
from apps.core.models.pricing import NET, ZERO
from apps.sales.models import SalesInvoice


def _percent(part, whole):
    return (Decimal(part) * 100 / whole).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) if whole else None


def with_achieved(targets, branch=None):
    """
    The targets with `achieved_amount`, `achieved_count` and their percents: net sales and number of the posted
    invoices of the month. For a user of one branch, those of the branch.
    """
    targets = list(targets)
    if not targets:
        return targets
    invoices = SalesInvoice.objects.filter(company=targets[0].company_id, status="posted")
    if branch is not None:
        invoices = invoices.filter(branch=branch)
    months = {target.month for target in targets}
    in_months = Q()
    for month in months:
        in_months |= Q(date__year=month.year, date__month=month.month)
    invoices = invoices.filter(in_months).annotate(month=TruncMonth("date"))

    achieved = {}
    for field in ("sales_rep_id", "customer_id"):
        wanted = {getattr(target, field) for target in targets} - {None}
        if wanted:
            rows = (
                invoices.filter(**{f"{field}__in": wanted})
                .order_by()
                .values_list(field, "month")
                .annotate(amount=Sum(NET), count=Count("pk"))
            )
            achieved.update({(field, party, month): (amount, count) for party, month, amount, count in rows})
    for target in targets:
        field = "sales_rep_id" if target.sales_rep_id else "customer_id"
        amount, count = achieved.get((field, getattr(target, field), target.month), (ZERO, 0))
        target.achieved_amount, target.achieved_count = amount, count
        target.amount_percent = _percent(amount, target.amount)
        target.count_percent = _percent(count, target.invoice_count)
    return targets


def collections(company, start, end, branch=None) -> list[dict]:
    """Money of customers by rep: what came in, what went back, and what is left. `id` is None for no rep."""
    payments = Payment.objects.filter(company=company, status="posted", date__gte=start, date__lte=end).filter(
        Q(payment_type="inbound", is_refund=False) | Q(payment_type="outbound", is_refund=True)
    )
    if branch is not None:
        payments = payments.filter(branch=branch)
    rows = payments.order_by().values("sales_rep_id", name=F("sales_rep__name")).annotate(
        receipt_count=Count("pk", filter=Q(is_refund=False)),
        received=Sum("amount", filter=Q(is_refund=False), default=ZERO),
        refunded=Sum("amount", filter=Q(is_refund=True), default=ZERO),
    )
    return [
        {
            "id": row["sales_rep_id"],
            "name": row["name"] or "",
            "receipt_count": row["receipt_count"],
            "received": row["received"],
            "refunded": row["refunded"],
            "net": row["received"] - row["refunded"],
        }
        for row in rows
    ]
