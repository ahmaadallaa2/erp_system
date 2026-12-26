"""sales_summary and purchases_summary: posted invoice lines, added up in one way or another."""

from dataclasses import dataclass
from datetime import date
from typing import Literal, Optional

from django.db.models import Case, Count, F, Sum, Value, When
from django.db.models.functions import TruncMonth

from apps.core.models.pricing import LINE_NET, LINE_QUANTITY
from apps.analytics_agent.contracts.facts import MAX_ROWS, Facts, dec
from apps.analytics_agent.contracts.plan import EntityRef, Period, Strict, TopN
from apps.analytics_agent.tools.base import Tool
from apps.analytics_agent.tools.periods import previous_period
from apps.inventory.models import Category
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.users.roles import scope_queryset_to_user_branch

DEFAULT_TOP = 10
UNCATEGORIZED = "uncategorized"


@dataclass(frozen=True)
class Source:
    model: type
    date_field: str
    partner: str  # the field of the invoice and the value of group_by


SALES = Source(SalesInvoiceItem, "date", "customer")
PURCHASES = Source(PurchaseInvoiceItem, "invoice_date", "supplier")


def _top_level_categories(company) -> dict[str, list]:
    """Name of each top-level category with the ids under it, at any depth."""
    parents = {pk: (parent, name) for pk, parent, name in Category.all_objects.filter(company=company).values_list("id", "parent_id", "name")}
    out: dict[str, list] = {}
    for pk in parents:
        top, seen = pk, set()
        while parents[top][0] in parents and top not in seen:
            seen.add(top)
            top = parents[top][0]
        out.setdefault(parents[top][1], []).append(pk)
    return out


def _months(start: date, end: date) -> list[str]:
    first, last = start.year * 12 + start.month - 1, end.year * 12 + end.month - 1
    return [f"{i // 12}-{i % 12 + 1:02d}" for i in range(first, last + 1)]


class InvoiceLinesTool(Tool):
    source: Source
    period_required = True

    def _lines(self, ctx, params, start, end):
        field = f"invoice__{self.source.date_field}"
        lines = self.source.model.objects.filter(
            invoice__company=ctx.company,
            invoice__status="posted",
            invoice__is_deleted=False,  # the lines do not go through the invoice's manager, which hides deleted ones
            **{f"{field}__gte": start, f"{field}__lte": end},
        )
        lines = scope_queryset_to_user_branch(lines, ctx.user, "invoice__branch_id")
        partner = params[f"{self.source.partner}_id"]
        if partner:
            lines = lines.filter(**{f"invoice__{self.source.partner}_id": partner.id})
        if params["product_id"]:
            lines = lines.filter(product_id=params["product_id"].id)
        # Distinct lines come from the scoping helper; a subquery keeps the sums free of it.
        return self.source.model.objects.filter(pk__in=lines.order_by().values("pk"))

    def _measure(self, metric):
        if metric == "quantity":
            return Sum(LINE_QUANTITY)
        if metric == "invoice_count":
            return Count("invoice_id", distinct=True)
        return Sum(LINE_NET)

    def _groups(self, ctx, lines, group_by):
        """The queryset with `key` and `label` of each group."""
        if group_by == "product":
            return lines.values(key=F("product__sku"), label=F("product__name"))
        if group_by == "branch":
            return lines.values(key=F("invoice__branch__code"), label=F("invoice__branch__name"))
        if group_by == "month":
            return lines.annotate(month=TruncMonth(f"invoice__{self.source.date_field}")).values("month")
        if group_by == "category":
            cases = [When(product__category_id__in=ids, then=Value(name)) for name, ids in _top_level_categories(ctx.company).items()]
            name = Case(*cases, default=Value(UNCATEGORIZED)) if cases else Value(UNCATEGORIZED)
            return lines.annotate(top=name).values(key=F("top"), label=F("top"))
        partner = self.source.partner
        return lines.values(key=F(f"invoice__{partner}__code"), label=F(f"invoice__{partner}__name"))

    def run(self, ctx, params):
        start, end = params["start_date"], params["end_date"]
        metric, group_by = params["metric"], params["group_by"]
        show = int if metric == "invoice_count" else dec
        unit = {"quantity": "quantity", "invoice_count": "count"}.get(metric, "currency")
        lines = self._lines(ctx, params, start, end)
        measure = self._measure(metric)
        # Never the sum of the groups: an invoice with three products is in three of them.
        whole = lines.aggregate(total=measure, documents=Count("invoice_id", distinct=True))
        values = {"total": show(whole["total"] or 0)}
        base = {"unit": unit, "period": (start, end), "document_count": whole["documents"]}

        if group_by == "none":
            before_start, before_end, label = previous_period(start, end)
            before = self._lines(ctx, params, before_start, before_end).aggregate(total=measure)["total"]
            previous = {"total": show(before), "label": label} if before else None
            return Facts(shape="scalar", values=values, previous=previous, row_count=1, **base)

        groups = self._groups(ctx, lines, group_by).annotate(value=measure)
        if group_by == "month":
            found = {f"{g['month']:%Y-%m}": g["value"] for g in groups.order_by("month")}
            rows = [{"key": m, "label": m, "value": show(found.get(m) or 0)} for m in _months(start, end)]
            return Facts(shape="series", values=values, rows=rows[-MAX_ROWS:], row_count=len(rows), **base)

        rows = [{"key": g["key"], "label": g["label"], "value": show(g["value"] or 0)} for g in groups.order_by(F("value").desc(nulls_last=True), "key")]
        ranked = group_by in ("product", self.source.partner)
        limit = (params["top_n"] or DEFAULT_TOP) if ranked else MAX_ROWS
        return Facts(shape="ranked" if ranked else "parts", values=values, rows=rows[:limit], row_count=len(rows), **base)


_HELP = {
    "product_id": 'filter by one product, as {"name": "..."}, or null',
    "top_n": "how many rows to rank, 1 to 50, or null",
}


class SalesSummary(InvoiceLinesTool):
    name = "sales_summary"
    description = "posted sales. Needs a period."
    param_help = {
        "metric": "revenue (default), quantity (units sold) or invoice_count",
        "group_by": "none (one total), month, customer, product, category or branch",
        "customer_id": 'filter by one customer, as {"name": "..."}, or null',
        **_HELP,
    }
    required_action = "sales.invoice.view"
    entities = {"customer_id": "customer", "product_id": "product"}
    source = SALES

    class llm_params(Strict):
        period: Optional[Period] = None
        metric: Literal["revenue", "quantity", "invoice_count"] = "revenue"
        group_by: Literal["none", "month", "customer", "product", "category", "branch"] = "none"
        customer_id: Optional[EntityRef] = None
        product_id: Optional[EntityRef] = None
        top_n: TopN = None


class PurchasesSummary(InvoiceLinesTool):
    name = "purchases_summary"
    description = "posted purchases from suppliers, without shipping and clearance. Needs a period."
    param_help = {
        "metric": "amount (default), quantity (units bought) or invoice_count",
        "group_by": "none (one total), month, supplier, product, category or branch",
        "supplier_id": 'filter by one supplier, as {"name": "..."}, or null',
        **_HELP,
    }
    required_action = "purchases.invoice.view"
    entities = {"supplier_id": "supplier", "product_id": "product"}
    source = PURCHASES

    class llm_params(Strict):
        period: Optional[Period] = None
        metric: Literal["amount", "quantity", "invoice_count"] = "amount"
        group_by: Literal["none", "month", "supplier", "product", "category", "branch"] = "none"
        supplier_id: Optional[EntityRef] = None
        product_id: Optional[EntityRef] = None
        top_n: TopN = None
