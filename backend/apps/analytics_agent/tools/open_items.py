"""open_receivables and open_payables: what is left to pay on posted invoices, on a given day."""

from typing import Optional

from django.contrib.contenttypes.models import ContentType
from django.db.models import DecimalField, F, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from apps.accounting.models.payment_allocation import PaymentAllocation
from apps.analytics_agent.contracts.facts import Facts, dec
from apps.analytics_agent.contracts.plan import EntityRef, Period, Strict, TopN
from apps.analytics_agent.tools.base import Tool
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.sales.models.sales_invoice import SalesInvoice
from apps.users.roles import scope_queryset_to_user_branch

MONEY = DecimalField(max_digits=20, decimal_places=2)


class OpenItemsTool(Tool):
    model: type
    date_field: str
    partner: str

    def run(self, ctx, params):
        as_of = params["as_of"] or ctx.today
        paid = (
            PaymentAllocation.objects.filter(
                invoice_content_type=ContentType.objects.get_for_model(self.model),
                invoice_object_id=OuterRef("pk"),
                payment__status="posted",
                payment__is_deleted=False,
                payment__date__lte=as_of,
            )
            .order_by()
            .values("invoice_object_id")
            .annotate(total=Sum("amount"))
            .values("total")
        )
        invoices = self.model.objects.filter(company=ctx.company, status="posted", **{f"{self.date_field}__lte": as_of})
        invoices = scope_queryset_to_user_branch(invoices, ctx.user, "branch_id")
        partner = params[f"{self.partner}_id"]
        if partner:
            invoices = invoices.filter(**{f"{self.partner}_id": partner.id})
        zero = Value(0, output_field=MONEY)
        due = invoices.annotate(due=F("total_amount") - F("returned_amount") - Coalesce(Subquery(paid, output_field=MONEY), zero, output_field=MONEY)).filter(due__gt=0)
        # One row per open invoice, added up here: the sums stay free of the joins of the scope.
        open_rows = due.values_list(f"{self.partner}__code", f"{self.partner}__name", self.date_field, "due")
        partners: dict[str, dict] = {}
        total = 0
        for code, name, day, amount in open_rows:
            row = partners.setdefault(code, {"key": code, "label": name, "value": 0, "invoice_count": 0, "oldest_invoice_date": day})
            row["value"] += amount
            row["invoice_count"] += 1
            row["oldest_invoice_date"] = min(row["oldest_invoice_date"], day)
            total += amount
        ranked = sorted(partners.values(), key=lambda r: (-r["value"], r["key"]))
        rows = [{**r, "value": dec(r["value"]), "oldest_invoice_date": r["oldest_invoice_date"].isoformat()} for r in ranked[: params["top_n"] or 10]]
        return Facts(
            shape="ranked",
            values={"total": dec(total), "invoice_count": sum(r["invoice_count"] for r in ranked)},
            rows=rows,
            period=(None, as_of),
            row_count=len(ranked),
            document_count=None,  # nothing open is an answer, not a period without data
        )


_HELP = {
    "as_of": "a period whose last day is the date asked about, or null for today",
    "top_n": "how many rows to rank, 1 to 50, or null",
}


class OpenReceivables(OpenItemsTool):
    name = "open_receivables"
    description = "what customers still owe on posted sales invoices, per customer."
    param_help = {"customer_id": 'filter by one customer, as {"name": "..."}, or null', **_HELP}
    required_action = "sales.invoice.view"
    entities = {"customer_id": "customer"}
    model, date_field, partner = SalesInvoice, "date", "customer"

    class llm_params(Strict):
        as_of: Optional[Period] = None
        customer_id: Optional[EntityRef] = None
        top_n: TopN = None


class OpenPayables(OpenItemsTool):
    name = "open_payables"
    description = "what the company still owes suppliers on posted purchase invoices, per supplier."
    param_help = {"supplier_id": 'filter by one supplier, as {"name": "..."}, or null', **_HELP}
    required_action = "purchases.invoice.view"
    entities = {"supplier_id": "supplier"}
    model, date_field, partner = PurchaseInvoice, "invoice_date", "supplier"

    class llm_params(Strict):
        as_of: Optional[Period] = None
        supplier_id: Optional[EntityRef] = None
        top_n: TopN = None
