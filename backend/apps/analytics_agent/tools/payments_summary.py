from typing import Literal, Optional

from django.db.models import Count, F, Q, Sum
from django.db.models.functions import TruncMonth

from apps.accounting.models.payment import Payment
from apps.analytics_agent.contracts.facts import Facts, dec
from apps.analytics_agent.contracts.plan import EntityRef, Period, Strict, TopN
from apps.analytics_agent.tools.base import Tool
from apps.analytics_agent.tools.invoice_lines import DEFAULT_TOP, _months
from apps.analytics_agent.tools.periods import previous_period
from apps.users.roles import scope_queryset_to_user_branch


class PaymentsSummary(Tool):
    name = "payments_summary"
    description = "money received from customers and paid to suppliers. Needs a period."
    param_help = {
        "payment_type": "inbound (received), outbound (paid), or null for both",
        "group_by": "none (one total), month, method or partner",
        "partner_id": 'filter by one customer or supplier, as {"name": "..."}, or null',
        "top_n": "how many partners to rank, 1 to 50, or null",
    }
    required_action = "accounting.payment.view"
    period_required = True
    entities = {"partner_id": "partner"}

    class llm_params(Strict):
        period: Optional[Period] = None
        payment_type: Optional[Literal["inbound", "outbound"]] = None
        group_by: Literal["none", "month", "method", "partner"] = "none"
        partner_id: Optional[EntityRef] = None
        top_n: TopN = None

    def _payments(self, ctx, params, start, end):
        payments = Payment.objects.filter(company=ctx.company, status="posted", date__gte=start, date__lte=end)
        payments = scope_queryset_to_user_branch(payments, ctx.user, "branch_id")
        if params["payment_type"]:
            payments = payments.filter(payment_type=params["payment_type"])
        if params["partner_id"]:
            payments = payments.filter(partner_id=params["partner_id"].id)
        return Payment.objects.filter(pk__in=payments.order_by().values("pk"))

    def run(self, ctx, params):
        start, end, kind = params["start_date"], params["end_date"], params["payment_type"]
        payments = self._payments(ctx, params, start, end)
        sums = {"inbound": Sum("amount", filter=Q(payment_type="inbound")), "outbound": Sum("amount", filter=Q(payment_type="outbound"))}
        whole = payments.aggregate(**sums, documents=Count("id"))
        received, paid = whole["inbound"] or 0, whole["outbound"] or 0
        # Money in and money out are never added together.
        values = {"total": dec(whole[kind])} if kind else {"inbound": dec(received), "outbound": dec(paid), "net": dec(received - paid)}
        base = {"period": (start, end), "document_count": whole["documents"]}

        if params["group_by"] == "none":
            previous = None
            if kind:
                before_start, before_end, label = previous_period(start, end)
                before = self._payments(ctx, params, before_start, before_end).aggregate(total=Sum("amount"))["total"]
                previous = {"total": dec(before), "label": label} if before else None
            return Facts(shape="scalar", values=values, previous=previous, row_count=1, **base)

        def row(key, label, group):
            amounts = {"value": dec(group.get(kind))} if kind else {"inbound": dec(group.get("inbound")), "outbound": dec(group.get("outbound"))}
            return {"key": key, "label": label, **amounts, "count": group.get("count", 0)}

        sums["count"] = Count("id")
        if params["group_by"] == "month":
            found = {f"{g['month']:%Y-%m}": g for g in payments.annotate(month=TruncMonth("date")).values("month").annotate(**sums).order_by("month")}
            rows = [row(m, m, found.get(m, {})) for m in _months(start, end)]
            return Facts(shape="series" if kind else "table", values=values, rows=rows, row_count=len(rows), **base)
        if params["group_by"] == "method":
            names = dict(Payment._meta.get_field("payment_method").flatchoices)
            groups = payments.values("payment_method").annotate(**sums, all=Sum("amount")).order_by("-all", "payment_method")
            rows = [row(g["payment_method"], str(names.get(g["payment_method"], g["payment_method"])), g) for g in groups]
            return Facts(shape="parts" if kind else "table", values=values, rows=rows, row_count=len(rows), **base)
        groups = payments.values(key=F("partner__code"), label=F("partner__name")).annotate(**sums, all=Sum("amount")).order_by("-all", "key")
        rows = [row(g["key"], g["label"], g) for g in groups]
        return Facts(shape="ranked" if kind else "table", values=values, rows=rows[: params["top_n"] or DEFAULT_TOP], row_count=len(rows), **base)
