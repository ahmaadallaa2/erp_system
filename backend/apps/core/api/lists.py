"""Search, ordering and totals shared by the document lists."""

from decimal import Decimal

from django.db.models import Count, DecimalField, F, Func, Q, Sum, Value
from django.db.models.functions import Coalesce, Lower
from drf_spectacular.utils import OpenApiParameter
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from apps.core.models.pricing import DUE, UNPAID
from apps.core.services.due_dates import overdue

# Letters that people type for one another in Arabic, and Arabic digits. The
# same folding as foldSearch() in frontend/src/lib/format.ts.
_FROM = "أإآىةؤئ" + "٠١٢٣٤٥٦٧٨٩" + "۰۱۲۳۴۵۶۷۸۹"
_TO = "ااايهوي" + "0123456789" * 2
_DROPPED = "".join(chr(code) for code in range(0x064B, 0x0653)) + "ـ"  # vowel marks and the stretch sign
_TABLE = str.maketrans(_FROM, _TO, _DROPPED)


def fold(text):
    # PostgreSQL has no text with a NUL in it.
    return text.lower().replace("\0", "").translate(_TABLE).strip()


def folded(column):
    """The same folding, done by PostgreSQL: translate() drops what has no counterpart."""
    return Func(Lower(column), Value(_FROM + _DROPPED), Value(_TO), function="translate")


def search(queryset, text, *columns):
    """Rows where one of the columns contains the text."""
    term = fold(text or "")
    if not term:
        return queryset
    names = {f"_search_{i}": folded(column) for i, column in enumerate(columns)}
    query = Q()
    for name in names:
        query |= Q(**{f"{name}__contains": term})
    return queryset.alias(**names).filter(query)


def order(queryset, value, allowed):
    """Order by a public name (`date`, `-date`). The id breaks ties, so no row is on two pages."""
    if not value:
        return queryset
    name = value.removeprefix("-")
    if name not in allowed:
        raise ValidationError({"ordering": f"Choose one of: {', '.join(allowed)}."})
    column = F(allowed[name])
    return queryset.order_by(column.desc() if value.startswith("-") else column.asc(), "-id")


def uuid_parameter(name, value):
    """An id from the address. Anything else is refused with the name of the parameter."""
    try:
        return serializers.UUIDField().run_validation(value)
    except serializers.ValidationError as error:
        raise ValidationError({name: error.detail}) from error


def statuses(value, allowed=("draft", "posted", "cancelled")):
    """`draft,posted` as a list; unknown names are ignored."""
    return [status for status in (value or "").split(",") if status in allowed]


SEARCH_PARAMETER = OpenApiParameter(
    "search", str, description="Part of the number or the name. Arabic letter variants and digits match each other."
)


UNPAID_PARAMETER = OpenApiParameter(
    "unpaid", bool, description="`true`: posted invoices that still have an amount due."
)


def unpaid(queryset):
    """Posted invoices that a payment can still be allocated to."""
    return queryset.filter(UNPAID, status="posted")


def active(queryset, value):
    """`is_active=true` or `false`; anything else keeps every record."""
    return queryset.filter(is_active=value == "true") if value in ("true", "false") else queryset


ACTIVE_PARAMETER = OpenApiParameter("is_active", bool, description="Only active (or only inactive) records.")


def ordering_parameter(allowed):
    return OpenApiParameter(
        "ordering", str, enum=[sign + name for name in allowed for sign in ("", "-")], description="`-` is descending."
    )


class _StatusTotalSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    total = serializers.DecimalField(max_digits=20, decimal_places=2)


class _OldestDraftSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    number = serializers.CharField()
    date = serializers.DateField()


class InvoiceSummarySerializer(serializers.Serializer):
    draft = _StatusTotalSerializer()
    posted = _StatusTotalSerializer()
    cancelled = _StatusTotalSerializer()
    overdue = _StatusTotalSerializer(help_text="Posted invoices past their due date, and what is still to pay on them.")
    oldest_draft = _OldestDraftSerializer(allow_null=True)


def invoice_summary(queryset, date_field):
    """Count and total of each status, and the draft that has waited longest."""
    summary = {status: {"count": 0, "total": Decimal("0.00")} for status in ("draft", "posted", "cancelled")}
    money = DecimalField(max_digits=20, decimal_places=2)
    rows = (
        queryset.order_by()
        .values("status")
        .annotate(count=Count("id"), total=Coalesce(Sum("total_amount"), Value(Decimal("0.00")), output_field=money))
    )
    for row in rows:
        summary[row["status"]] = {"count": row["count"], "total": row["total"]}

    late = overdue(queryset).aggregate(count=Count("id"), total=Sum(DUE))
    summary["overdue"] = {"count": late["count"], "total": late["total"] or Decimal("0.00")}

    oldest = queryset.filter(status="draft").order_by(date_field, "invoice_number", "id").first()
    summary["oldest_draft"] = oldest and {
        "id": oldest.pk,
        "number": oldest.invoice_number,
        "date": getattr(oldest, date_field),
    }
    return InvoiceSummarySerializer(summary).data
