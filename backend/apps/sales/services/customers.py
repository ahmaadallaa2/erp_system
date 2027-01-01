"""What a company knows about a customer that decides on a sale."""

from django.core.exceptions import ValidationError
from django.db.models import F, Max, Sum
from django.db.models.functions import Coalesce

from apps.core.models.pricing import LINE_NET, LINE_QUANTITY
from apps.partners.models import Partner
from apps.sales.models import SalesInvoiceItem


def check_may_buy(customer):
    """Refuses a new sale to a customer whom the company stopped selling to. It is asked again when a draft is posted."""
    # Deleted ones too: deleting a customer does not allow selling to them again.
    stopped = Partner.all_objects.filter(pk=customer.pk, sales_stopped=True).values_list("sales_stopped_reason", flat=True).first()
    if stopped is not None:
        raise ValidationError(f"Sales to '{customer.name}' are stopped." + (f" {stopped}" if stopped else ""))


def bought(company, customer, branch=None) -> list[dict]:
    """The products a customer bought and kept, with the last price and the last day. A line that came back whole is left out."""
    lines = SalesInvoiceItem.objects.filter(
        invoice__company=company, invoice__customer=customer, invoice__status="posted", invoice__is_deleted=False,
        quantity__gt=F("returned_quantity"),
    )
    if branch is not None:
        lines = lines.filter(invoice__branch=branch)
    totals = lines.order_by().values("product_id").annotate(
        quantity=Sum(LINE_QUANTITY), total=Sum(LINE_NET), last_date=Max("invoice__date")
    )
    totals = {row["product_id"]: row for row in totals}
    last = (
        lines.order_by("product_id", "-invoice__date", "-invoice__posted_at", "-pk")
        .distinct("product_id")
        .values(
            "product_id", "invoice_id", "invoice__invoice_number", "product__name", "product__sku", "product__barcode", "discount_percent",
            price=Coalesce("entered_price", "unit_price"), unit_name=Coalesce("unit__unit__name", "product__unit__name"),
        )
    )  # fmt: skip
    return [
        {
            "product": row["product_id"],
            "name": row["product__name"],
            "sku": row["product__sku"],
            "barcode": row["product__barcode"],
            "last_price": row["price"],
            "last_unit": row["unit_name"],
            "last_discount": row["discount_percent"],
            "last_invoice": row["invoice_id"],
            "last_number": row["invoice__invoice_number"],
            **{name: totals[row["product_id"]][name] for name in ("quantity", "total", "last_date")},
        }
        for row in last
    ]
