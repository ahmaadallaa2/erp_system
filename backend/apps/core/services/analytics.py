"""Figures of the five dashboard views (GET /api/dashboard/<view>/).

Every figure is worked out here, so a page only prints them. Rules that hold for all views:

- Posted documents only; deleted ones are left out.
- A scope limits every query: the user's company, and one branch or all the user may see.
- Months without documents are returned as zero. A month that the period does not cover
  completely, or that is not over yet, is marked `partial`.
- `previous` is the period of the same length that ends the day before this one. Without
  documents in it there is nothing to compare with, so `previous` and the change are None.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count, DecimalField, Exists, F, Max, Min, OuterRef, Q, Sum
from django.db.models.functions import Round, TruncMonth

from apps.core.models.pricing import DUE, LINE_NET, LINE_QUANTITY, NET, UNPAID
from apps.accounting.models.payment import Payment
from apps.accounting.services.reports import FinancialReportService
from apps.core.models.company import Branch
from apps.core.services.dashboard import ZERO, low_stock
from apps.inventory.models.category import Category
from apps.inventory.models.stock_balance import StockBalance
from apps.inventory.models.stock_movement import StockMovement
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models.sales_invoice import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.users.roles import has_erp_action_permission

TOP = 10
DEFAULT_MONTHS = 12
NOT_SOLD_DAYS = 90
# The account AccountingService posts the cost of goods to.
COGS_CODE = "5001"
AGE_BUCKETS = (("0_30", 0, 30), ("31_60", 31, 60), ("61_90", 61, 90), ("over_90", 91, None))
MONEY = DecimalField(max_digits=20, decimal_places=2)

# Limits of the figures. The page shows a sentence for each code.
NOTE_NO_PRODUCT_PROFIT = "no_product_profit"  # sales lines do not store their cost
NOTE_AGE_NOT_OVERDUE = "age_not_overdue"  # invoices have no due date
NOTE_COMPANY_EXPENSES = "company_expenses_excluded"  # booked without a branch
NOTE_LEDGER_DATES = "ledger_dates"  # a cancellation counts on the day it was made
NOTE_STOCK_NOW = "stock_now"  # there is no stock value of an earlier day
NOTE_MIXED_UNITS = "mixed_units"  # quantities add pieces, boxes, ...
NOTE_NO_REORDER_POINTS = "no_reorder_points"  # only products at zero can be found


@dataclass(frozen=True)
class Scope:
    """What to report on. Build it with `read_scope`, which decides once which branch the user may see."""

    user: object
    branch: object  # None: the whole company, only for users with company-wide access
    start: date
    end: date
    today: date

    @property
    def company(self):
        return self.user.company

    @property
    def previous(self):
        end = self.start - timedelta(days=1)
        return end - (self.end - self.start), end

    def may(self, action):
        return has_erp_action_permission(self.user, action)

    def documents(self, queryset, *branch_paths, company_path="company"):
        """The rows of the company, or of the branch when there is one."""
        queryset = queryset.filter(**{company_path: self.company})
        if self.branch is None:
            return queryset
        chosen = Q()
        for path in branch_paths:
            chosen |= Q(**{path: self.branch.pk})
        return queryset.filter(chosen)


# --- Small parts -------------------------------------------------------------


def default_start(end):
    """The first day of the month that makes twelve months with the one of `end`."""
    index = end.year * 12 + end.month - DEFAULT_MONTHS
    return date(index // 12, index % 12 + 1, 1)


def year_earlier(day):
    try:
        return day.replace(year=day.year - 1)
    except ValueError:  # 29 February
        return day.replace(year=day.year - 1, day=28)


def month_after(first):
    return (first + timedelta(days=32)).replace(day=1)


def month_buckets(scope):
    """One row per calendar month the period touches."""
    buckets = []
    first = scope.start.replace(day=1)
    while first <= scope.end:
        last = month_after(first) - timedelta(days=1)
        start, end = max(first, scope.start), min(last, scope.end)
        buckets.append(
            {
                "month": first,
                "start_date": start,
                "end_date": end,
                "partial": start > first or end < last or last >= scope.today,
            }
        )
        first = month_after(first)
    return buckets


def _percent(part, whole):
    return (Decimal(part) * 100 / whole).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def share(part, whole):
    return _percent(part, whole) if whole > 0 else None


def figure(value, previous=None):
    """A value with the one before it. A change from zero or from a loss is not a percentage."""
    change = _percent(value - previous, previous) if value is not None and previous is not None and previous > 0 else None
    return {"value": value, "previous": previous, "change_percent": change}


def _between(field, start, end):
    return Q(**{f"{field}__gte": start, f"{field}__lte": end})


def _by_month(queryset, field, **sums):
    """{first day of the month: row}, grouped in the database."""
    rows = queryset.annotate(_month=TruncMonth(field)).order_by("_month").values("_month").annotate(**sums)
    return {row["_month"]: row for row in rows}


def _average(total, count):
    return (total / count).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if count else None


def _top_level(company):
    """{category id: (id, name) of its top-level category}."""
    categories = {
        pk: (parent, name) for pk, parent, name in Category._base_manager.filter(company=company).values_list("id", "parent_id", "name")
    }

    def top(pk):
        seen = set()
        while categories[pk][0] in categories and pk not in seen:
            seen.add(pk)
            pk = categories[pk][0]
        return pk, categories[pk][1]

    return {pk: top(pk) for pk in categories}


def _by_top_category(rows, company, whole):
    """Adds up (category_id, total) rows under their top-level categories, largest first."""
    tops = _top_level(company)
    totals = {}
    for category_id, total in rows:
        key = tops.get(category_id, (None, None))
        totals[key] = totals.get(key, ZERO) + total
    return [
        {"id": pk, "name": name, "total": total, "share": share(total, whole)}
        for (pk, name), total in sorted(totals.items(), key=lambda item: (-item[1], item[0][1] or ""))
    ]


# --- Sales and purchases -----------------------------------------------------


def _invoices(scope, model):
    return scope.documents(model.objects.filter(status="posted"), "branch_id")


def _invoice_totals(scope, model, field, with_year_earlier=False):
    """Total, count and average of the period, the period before and each month."""
    invoices = _invoices(scope, model)
    before = _between(field, *scope.previous)
    rest = invoices.aggregate(
        total=Sum(NET, filter=before),
        count=Count("id", filter=before),
        first=Min(field),
        unpaid=Sum(DUE, filter=UNPAID),
    )
    sums = {"total": Sum(NET), "count": Count("id")}
    months = _by_month(invoices.filter(_between(field, scope.start, scope.end)), field, **sums)
    monthly = [
        {
            **bucket,
            "total": months.get(bucket["month"], {}).get("total") or ZERO,
            "count": months.get(bucket["month"], {}).get("count") or 0,
        }
        for bucket in month_buckets(scope)
    ]

    if with_year_earlier:
        # The same days a year earlier, so an unfinished month is compared with the same part of the other one.
        start, end = year_earlier(scope.start), year_earlier(scope.end)
        earlier = _by_month(invoices.filter(_between(field, start, end)), field, **sums)
        for row in monthly:
            known = rest["first"] is not None and rest["first"] <= year_earlier(row["end_date"])
            row["year_earlier"] = (
                (earlier.get(year_earlier(row["month"]), {}).get("total") or ZERO) if known else None
            )

    total = sum((row["total"] for row in monthly), ZERO)
    count = sum(row["count"] for row in monthly)
    had_any = rest["count"] > 0
    return {
        "total": figure(total, rest["total"] if had_any else None),
        "count": figure(count, rest["count"] if had_any else None),
        "average": figure(_average(total, count), _average(rest["total"], rest["count"]) if had_any else None),
        "unpaid": rest["unpaid"] or ZERO,
        "monthly": monthly,
    }


def _lines(scope, model, field):
    return scope.documents(
        model.objects.filter(invoice__status="posted", invoice__is_deleted=False).filter(
            _between(f"invoice__{field}", scope.start, scope.end)
        ),
        "invoice__branch_id",
        company_path="invoice__company",
    )


def _top_partners(scope, model, field, partner, whole):
    rows = (
        _invoices(scope, model)
        .filter(_between(field, scope.start, scope.end))
        .values(partner_pk=F(f"{partner}_id"), name=F(f"{partner}__name"))
        .annotate(total=Sum(NET), count=Count("pk"))
        .order_by("-total", "partner_pk")[:TOP]
    )
    return [
        {
            "id": row["partner_pk"],
            "name": row["name"],
            "total": row["total"],
            "count": row["count"],
            "share": share(row["total"], whole),
        }
        for row in rows
    ]


def _top_products(lines, whole):
    rows = (
        lines.values(
            "product_id",
            name=F("product__name"),
            sku=F("product__sku"),
            unit_name=F("product__unit__name"),
        )
        .annotate(total=Sum(LINE_NET), sold=Sum(LINE_QUANTITY))
        .order_by("-total", "product_id")[:TOP]
    )
    return [
        {
            "id": row["product_id"],
            "name": row["name"],
            "sku": row["sku"],
            "unit": row["unit_name"],
            "quantity": row["sold"],
            "total": row["total"],
            "share": share(row["total"], whole),
        }
        for row in rows
    ]


def sales_dashboard(scope):
    totals = _invoice_totals(scope, SalesInvoice, "date", with_year_earlier=True)
    revenue = totals["total"]["value"]
    lines = _lines(scope, SalesInvoiceItem, "date")
    categories = list(
        lines.order_by("product__category_id").values_list("product__category_id").annotate(total=Sum(LINE_NET))
    )
    lines_total = sum((total for _, total in categories), ZERO)

    in_branches = dict(
        _invoices(scope, SalesInvoice)
        .filter(_between("date", scope.start, scope.end))
        .order_by("branch_id")
        .values_list("branch_id")
        .annotate(total=Sum(NET))
    )
    branches = [
        {"id": pk, "name": name, "total": in_branches.get(pk, ZERO), "share": share(in_branches.get(pk, ZERO), revenue)}
        for pk, name in scope.documents(Branch.objects.all(), "pk").values_list("id", "name")
    ]

    return {
        "revenue": totals["total"],
        "invoice_count": totals["count"],
        "average_invoice": totals["average"],
        "unpaid": totals["unpaid"],
        "monthly": totals["monthly"],
        "top_customers": _top_partners(scope, SalesInvoice, "date", "customer", revenue),
        "top_products": _top_products(lines, lines_total),
        "categories": _by_top_category(categories, scope.company, lines_total),
        "branches": sorted(branches, key=lambda row: (-row["total"], row["name"])),
        "notes": [NOTE_NO_PRODUCT_PROFIT],
    }


def invoice_days(scope, measure):
    """Each day of the period with its posted invoices, days without one too, and the best of them."""
    model, field = {"sales": (SalesInvoice, "date"), "purchases": (PurchaseInvoice, "invoice_date")}[measure]
    rows = {
        row[field]: row
        for row in _invoices(scope, model)
        .filter(_between(field, scope.start, scope.end))
        .order_by(field)
        .values(field)
        .annotate(total=Sum(NET), count=Count("id"))
    }
    days = [
        {"date": day, "total": rows[day]["total"] if day in rows else ZERO, "count": rows[day]["count"] if day in rows else 0}
        for day in (scope.start + timedelta(days=i) for i in range((scope.end - scope.start).days + 1))
    ]
    total = sum((day["total"] for day in days), ZERO)
    # The first of equals. A period without a sale has no best day.
    best = max(days, key=lambda day: day["total"])
    return {
        "measure": measure,
        "total": total,
        "active_days": len(rows),
        "average": _average(total, len(rows)),
        "best": best if best["total"] > 0 else None,
        "days": days,
        "notes": [],
    }


def purchases_dashboard(scope):
    totals = _invoice_totals(scope, PurchaseInvoice, "invoice_date")
    lines = _lines(scope, PurchaseInvoiceItem, "invoice_date")
    invoices = _invoices(scope, PurchaseInvoice)
    now, before = _between("invoice_date", scope.start, scope.end), _between("invoice_date", *scope.previous)
    landed = invoices.aggregate(
        shipping=Sum("shipping_cost", filter=now),
        clearance=Sum("clearance_cost", filter=now),
        shipping_before=Sum("shipping_cost", filter=before),
        clearance_before=Sum("clearance_cost", filter=before),
    )
    whole = totals["total"]["value"]
    # Shares of the goods alone: shipping and clearance belong to an invoice, not to a product.
    goods = lines.aggregate(total=Sum(LINE_NET))["total"] or ZERO
    shipping, clearance = landed["shipping"] or ZERO, landed["clearance"] or ZERO

    return {
        "total": totals["total"],
        "invoice_count": totals["count"],
        "average_invoice": totals["average"],
        "unpaid": totals["unpaid"],
        "monthly": totals["monthly"],
        "shipping": {**figure(shipping, landed["shipping_before"]), "share": share(shipping, whole)},
        "clearance": {**figure(clearance, landed["clearance_before"]), "share": share(clearance, whole)},
        "top_suppliers": _top_partners(scope, PurchaseInvoice, "invoice_date", "supplier", whole),
        "top_products": _top_products(lines, goods),
        "notes": [],
    }


# --- Inventory ---------------------------------------------------------------

# Rounded per balance, so the parts always add up to the total.
_VALUE = Round(F("quantity") * F("product__average_cost"), 2, output_field=MONEY)


def _balances(scope):
    return scope.documents(StockBalance.objects.all(), "warehouse__branch_id")


def _movements(scope):
    """Quantity in and out per month. Moving stock inside the scope is neither."""
    lines = scope.documents(
        StockMovement.objects.filter(transaction__status="posted").filter(
            _between("transaction__date", scope.start, scope.end)
        ),
        "transaction__source_warehouse__branch_id",
        "transaction__destination_warehouse__branch_id",
        company_path="transaction__company",
    )
    came, went = Q(transaction__transaction_type="IN"), Q(transaction__transaction_type="OUT")
    if scope.branch is not None:
        transfer = Q(transaction__transaction_type="TRANSFER")
        here = scope.branch.pk
        source, target = "transaction__source_warehouse__branch_id", "transaction__destination_warehouse__branch_id"
        came |= transfer & Q(**{target: here}) & ~Q(**{source: here})
        went |= transfer & Q(**{source: here}) & ~Q(**{target: here})

    months = _by_month(
        lines, "transaction__date", came=Sum("quantity", filter=came), went=Sum("quantity", filter=went)
    )
    rows = [
        {
            **bucket,
            "quantity_in": months.get(bucket["month"], {}).get("came") or ZERO,
            "quantity_out": months.get(bucket["month"], {}).get("went") or ZERO,
        }
        for bucket in month_buckets(scope)
    ]
    units = lines.filter(came | went).aggregate(n=Count("product__unit_id", distinct=True))["n"]
    return rows, units > 1


def _not_sold(scope, balances):
    """Products in stock that no posted invoice of the scope sold in the last 90 days."""
    since = scope.today - timedelta(days=NOT_SOLD_DAYS)
    sees_cost = scope.may("inventory.cost.view")
    sales = scope.documents(
        SalesInvoiceItem.objects.filter(invoice__status="posted", invoice__is_deleted=False),
        "invoice__branch_id",
        company_path="invoice__company",
    )
    recent = sales.filter(product_id=OuterRef("product_id"), invoice__date__gte=since)
    left = balances.filter(quantity__gt=0).filter(~Exists(recent))
    whole = left.aggregate(count=Count("product_id", distinct=True), value=Sum(_VALUE))
    rows = list(
        left.values("product_id", name=F("product__name"), sku=F("product__sku"), unit=F("product__unit__name"))
        .annotate(stock=Sum("quantity"), value=Sum(_VALUE))
        # The order would give the values away.
        .order_by("-value" if sees_cost else "-stock", "product_id")[:TOP]
    )
    last = dict(
        sales.filter(product_id__in=[row["product_id"] for row in rows])
        .order_by("product_id")
        .values_list("product_id")
        .annotate(last=Max("invoice__date"))
    )
    return {
        "days": NOT_SOLD_DAYS,
        "since": since,
        "count": whole["count"],
        "value": (whole["value"] or ZERO) if sees_cost else None,
        "products": [
            {
                "id": row["product_id"],
                "name": row["name"],
                "sku": row["sku"],
                "unit": row["unit"],
                "quantity": row["stock"],
                "value": row["value"] if sees_cost else None,
                "last_sale": last.get(row["product_id"]),
            }
            for row in rows
        ],
    }


def _stock_value(balances):
    return balances.aggregate(
        value=Sum(_VALUE),
        items=Count("product_id", distinct=True),
        set_points=Count("id", filter=Q(reorder_point__gt=0)),
    )


def inventory_dashboard(scope):
    balances = _balances(scope)
    cells = list(
        balances.order_by("warehouse_id")
        .values("warehouse_id", "product__category_id", name=F("warehouse__name"))
        .annotate(value=Sum(_VALUE))
    )
    stock = _stock_value(balances)
    whole = stock["value"] or ZERO
    warehouses = {}
    for cell in cells:
        row = warehouses.setdefault(cell["warehouse_id"], {"id": cell["warehouse_id"], "name": cell["name"], "total": ZERO})
        row["total"] += cell["value"]
    warehouses = [
        {**row, "share": share(row["total"], whole)}
        for row in sorted(warehouses.values(), key=lambda row: (-row["total"], row["name"]))
    ]

    low = low_stock(balances)
    low_rows = low.values(
        "quantity", "reorder_point", "product_id", "warehouse_id",
        name=F("product__name"), sku=F("product__sku"), unit=F("product__unit__name"),
        warehouse_name=F("warehouse__name"),
    ).order_by("quantity", "product__name", "id")[:TOP]

    notes = [NOTE_STOCK_NOW]
    movements = None
    if scope.may("inventory.stock_transaction.view"):
        movements, mixed = _movements(scope)
        if mixed:
            notes.append(NOTE_MIXED_UNITS)
    if stock["items"] and not stock["set_points"]:
        notes.append(NOTE_NO_REORDER_POINTS)

    # Which products do not sell can be read from the invoices or from the movements, so one of them is needed.
    reads_sales = scope.may("sales.invoice.view") or scope.may("inventory.stock_transaction.view")
    sees_cost = scope.may("inventory.cost.view")
    return {
        "value": whole if sees_cost else None,
        "items": stock["items"],
        "warehouses": warehouses if sees_cost else None,
        "categories": _by_top_category(
            ((cell["product__category_id"], cell["value"]) for cell in cells), scope.company, whole
        )
        if sees_cost
        else None,
        "low_stock": {"count": low.count(), "products": list(low_rows)},
        "monthly": movements,
        "not_sold": _not_sold(scope, balances) if reads_sales else None,
        "notes": notes,
    }


# --- Finance -----------------------------------------------------------------


def _profit(scope):
    """Revenue, cost of goods, other expenses and net profit, from the rows of the income statement."""

    def parts(items, *group):
        rows = items.order_by().values(
            *group, "account__code", "account__account_type", "account__normal_balance"
        ).annotate(debits=Sum("debit"), credits=Sum("credit"))
        result = {}
        for row in rows:
            balance = row["credits"] - row["debits"]
            if row["account__normal_balance"] != "credit":
                balance = -balance
            if row["account__account_type"] == "income":
                part = "revenue"
            else:
                part = "cost_of_goods" if row["account__code"] == COGS_CODE else "expenses"
            into = result.setdefault(
                row.get("_month"), {"revenue": ZERO, "cost_of_goods": ZERO, "expenses": ZERO}
            )
            into[part] += balance
        for into in result.values():
            into["net_profit"] = into["revenue"] - into["cost_of_goods"] - into["expenses"]
        return result

    def items(start, end):
        return FinancialReportService.posted_items(("income", "expense"), scope.company, start, end, scope.branch)

    months = parts(items(scope.start, scope.end).annotate(_month=TruncMonth("entry__date")), "_month")
    before = parts(items(*scope.previous)).get(None, {})
    names = ("revenue", "cost_of_goods", "expenses", "net_profit")
    monthly = [
        {**bucket, **{name: months.get(bucket["month"], {}).get(name, ZERO) for name in names}}
        for bucket in month_buckets(scope)
    ]
    return {
        **{name: figure(sum((row[name] for row in monthly), ZERO), before.get(name)) for name in names},
        "monthly": monthly,
    }


def _payments(scope):
    return scope.documents(Payment.objects.filter(status="posted"), "branch_id")


def _cash(scope):
    payments = _payments(scope)
    sums = {
        "inbound": Sum("amount", filter=Q(payment_type="inbound")),
        "outbound": Sum("amount", filter=Q(payment_type="outbound")),
    }
    months = _by_month(payments.filter(_between("date", scope.start, scope.end)), "date", **sums)
    before = payments.filter(_between("date", *scope.previous)).aggregate(**sums, count=Count("id"))
    monthly = []
    for bucket in month_buckets(scope):
        row = months.get(bucket["month"], {})
        came, went = row.get("inbound") or ZERO, row.get("outbound") or ZERO
        monthly.append({**bucket, "money_in": came, "money_out": went, "net": came - went})
    came, went = sum((row["money_in"] for row in monthly), ZERO), sum((row["money_out"] for row in monthly), ZERO)
    came_before, went_before = before["inbound"] or ZERO, before["outbound"] or ZERO
    known = before["count"] > 0
    return {
        "money_in": figure(came, came_before if known else None),
        "money_out": figure(went, went_before if known else None),
        "net": figure(came - went, came_before - went_before if known else None),
        "monthly": monthly,
    }


def _ages(scope, model, field, payment_type):
    """What is left to pay on posted invoices today, by days since the invoice date."""
    sums = {}
    for name, youngest, oldest in AGE_BUCKETS:
        # An invoice dated after today is as new as one of today.
        when = Q() if youngest == 0 else Q(**{f"{field}__lte": scope.today - timedelta(days=youngest)})
        if oldest is not None:
            when &= Q(**{f"{field}__gte": scope.today - timedelta(days=oldest)})
        sums[f"total_{name}"] = Sum(DUE, filter=when & UNPAID)
        sums[f"count_{name}"] = Count("id", filter=when & UNPAID)
    row = _invoices(scope, model).aggregate(**sums, allocated=Sum("amount_paid"))
    whole = sum((row[f"total_{name}"] or ZERO for name, _, _ in AGE_BUCKETS), ZERO)
    money = _payments(scope).aggregate(
        paid=Sum("amount", filter=Q(payment_type=payment_type, is_refund=False)),
        refunded=Sum("amount", filter=Q(is_refund=True) & ~Q(payment_type=payment_type)),
    )
    paid = (money["paid"] or ZERO) - (money["refunded"] or ZERO)
    return {
        "total": whole,
        # Payments that no invoice has been matched with: the summary takes them off, the ages cannot.
        "unallocated_payments": paid - (row["allocated"] or ZERO),
        "ages": [
            {
                "age": name,
                "total": row[f"total_{name}"] or ZERO,
                "count": row[f"count_{name}"],
                "share": share(row[f"total_{name}"] or ZERO, whole),
            }
            for name, _, _ in AGE_BUCKETS
        ],
    }


def finance_dashboard(scope):
    notes = [NOTE_AGE_NOT_OVERDUE, NOTE_LEDGER_DATES]
    if scope.branch is not None:
        notes.insert(0, NOTE_COMPANY_EXPENSES)
    return {
        "profit": _profit(scope),
        "cash": _cash(scope) if scope.may("accounting.payment.view") else None,
        "receivables": _ages(scope, SalesInvoice, "date", "inbound") if scope.may("sales.invoice.view") else None,
        "payables": (
            _ages(scope, PurchaseInvoice, "invoice_date", "outbound") if scope.may("purchases.invoice.view") else None
        ),
        "notes": notes,
    }


# --- Overview ----------------------------------------------------------------


def _overview_inventory(scope):
    balances = _balances(scope)
    stock = _stock_value(balances)
    value = (stock["value"] or ZERO) if scope.may("inventory.cost.view") else None
    return {"value": value, "items": stock["items"], "low_stock_count": low_stock(balances).count()}


def overview_dashboard(scope):
    """The first figures of every view. A part the user may not read is None."""

    def part(action, build, *args):
        return build(scope, *args) if scope.may(action) else None

    profit = part("accounting.reports.view", _profit)
    return {
        "sales": part("sales.invoice.view", _invoice_totals, SalesInvoice, "date"),
        "purchases": part("purchases.invoice.view", _invoice_totals, PurchaseInvoice, "invoice_date"),
        "profit": profit
        and {
            "net_profit": profit["net_profit"],
            "monthly": [
                {key: row[key] for key in ("month", "start_date", "end_date", "partial", "net_profit")}
                for row in profit["monthly"]
            ],
        },
        "cash": part("accounting.payment.view", _cash),
        "inventory": part("inventory.stock_balance.view", _overview_inventory),
        "notes": [NOTE_COMPANY_EXPENSES] if profit and scope.branch is not None else [],
    }
