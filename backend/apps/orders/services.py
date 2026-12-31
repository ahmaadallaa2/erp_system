"""Quotations and purchase orders: writing one, sending it, making its invoices, and closing it."""

from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.core.api.exceptions import Conflict
from apps.core.models.pricing import ZERO, cents, check_discount, reprice
from apps.core.services.clock import dashboard_today
from apps.core.services.locks import lock_by_id
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.sales.services.customers import check_may_buy
from apps.sales.services.prices import PriceGuard

from .models import Order, OrderInvoice, OrderLine

SALES = Order.Kind.SALES
Status = Order.Status


def _locked(pk, *statuses) -> Order:
    order = lock_by_id(Order, pk)
    if order.status not in statuses:
        raise Conflict("The document has changed. Refresh the page.")
    return order


@transaction.atomic
def write(user, *, lines, existing=None, **fields) -> Order:
    """Saves a draft. `lines`: dicts of product, quantity, unit_price and discount_percent. Written whole each time."""
    if existing:
        order = _locked(existing, Status.DRAFT)
    else:
        order = Order(company=user.company, created_by=user)
    selling = fields.get("kind", order.kind) == SALES
    guard = PriceGuard(user, order, order.partner if existing else None, key="product_id") if selling else None
    if guard and fields["partner"].pk != (order.partner_id if existing else None):
        check_may_buy(fields["partner"])
    if existing:
        order.lines.all().delete()
    for name, value in fields.items():
        setattr(order, name, value)
    order.save()
    items = [OrderLine(order=order, **line) for line in lines]
    for item in items:
        item.take_unit()
        item.price()
        # `bulk_create` does not check: a large price for a small unit is refused here.
        item.clean_fields(exclude=("order", "product", "unit"))
    check_discount(order, items)
    OrderLine.objects.bulk_create(items)
    order.recalculate()
    if guard:
        guard.check(order.partner)
    return order


@transaction.atomic
def delete(pk):
    _locked(pk, Status.DRAFT).delete()


@transaction.atomic
def open_order(pk, user):
    """Sends a quotation, or approves a purchase order. From now on it can be invoiced, and it does not change."""
    order = _locked(pk, Status.DRAFT)
    if not order.lines.exists():
        raise ValidationError("Cannot send an empty document.")
    if order.kind == SALES:
        check_may_buy(order.partner)
    _reprice(order)
    order.status, order.opened_by, order.opened_at = Status.OPEN, user, timezone.now()
    order.save(update_fields=["status", "opened_by", "opened_at", "updated_at"])


@transaction.atomic
def back_to_draft(pk):
    """To change what was sent, as long as nothing of it is on an invoice."""
    order = _locked(pk, Status.OPEN, Status.CLOSED)
    if _live_invoices(order):
        raise ValidationError("An invoice was made from this document, so it cannot be changed.")
    order.status, order.closing_reason = Status.DRAFT, ""
    order.opened_by = order.opened_at = order.closed_by = order.closed_at = None
    order.save()


@transaction.atomic
def close(pk, user, reason):
    """The customer declined, or the rest is not coming."""
    order = _locked(pk, Status.OPEN)
    order.status, order.closing_reason = Status.CLOSED, reason
    order.closed_by, order.closed_at = user, timezone.now()
    order.save(update_fields=["status", "closing_reason", "closed_by", "closed_at", "updated_at"])


def _live_invoices(order):
    return [link for link in order.invoices.select_related("sales_invoice", "purchase_invoice") if link.is_live]


def _reprice(order):
    """The VAT of today: the company may have registered since the draft was written."""
    items = list(order.lines.select_related("product"))
    for item in items:
        item.order = order
        item.price()
    OrderLine.objects.bulk_update(items, ["tax_category", "tax_rate", "line_total"])
    order.recalculate()


@transaction.atomic
def make_invoice(pk, user, quantities, warehouse=None):
    """
    A draft invoice with these quantities: {line id: quantity}. The prices and the discounts are those of the order;
    the VAT is that of today. The user goes on from the draft as from any other.
    """
    order = _locked(pk, Status.OPEN)
    lines = list(order.lines.with_invoiced().select_related("product", "unit__unit"))
    unknown = set(quantities) - {line.pk for line in lines}
    if unknown or not quantities:
        raise ValidationError({"lines": "Choose what goes on the invoice."})
    chosen = [line for line in lines if line.pk in quantities]
    for line in chosen:
        if quantities[line.pk] > line.left:
            raise ValidationError({"lines": f"Only {line.left} of '{line.product.name}' is left."})

    invoice = _new_invoice(order, user, warehouse or order.warehouse)
    model = SalesInvoiceItem if order.kind == SALES else PurchaseInvoiceItem
    items = [
        model(
            invoice=invoice,
            product=line.product,
            unit_price=line.unit_price,
            discount_percent=line.discount_percent,
            **_quantity_of(line, quantities[line.pk]),
        )
        for line in chosen
    ]
    for item in items:
        item.save()
    # The part of the discount that belongs to these quantities, so that the invoices add up to the order.
    discount = sum((_share(line, line.invoiced + quantities[line.pk]) - _share(line, line.invoiced) for line in chosen), ZERO)
    invoice.discount_amount = min(discount, sum((item.value_after_own_discount for item in items), ZERO))
    invoice.save(update_fields=["discount_amount", "updated_at"])
    reprice(invoice)
    field = "sales_invoice" if order.kind == SALES else "purchase_invoice"
    OrderInvoice.objects.create(order=order, **{field: invoice})
    return invoice


def _quantity_of(line, quantity):
    """The quantity of an order line for its invoice line, in the unit and with the factor of the order."""
    if line.unit_id is None:
        return {"quantity": quantity}
    entered = cents(quantity / line.unit_factor)
    if entered * line.unit_factor != quantity:
        raise ValidationError({"lines": f"'{line.product.name}' is ordered by {line.unit.unit.name}: choose a quantity that fits it."})
    return {
        "unit": line.unit, "unit_factor": line.unit_factor, "entered_quantity": entered, "entered_price": line.entered_price,
    }  # fmt: skip


def _share(line, quantity):
    return cents(line.discount_share * min(quantity, line.quantity) / line.quantity)


def _new_invoice(order, user, warehouse):
    if order.kind == SALES:
        check_may_buy(order.partner)
    today = dashboard_today()
    days = order.partner.payment_days
    common = {
        "company": order.company,
        "branch": order.branch,
        "warehouse": warehouse,
        "due_date": today + timedelta(days=days) if days is not None else None,
        "notes": order.notes,
        "created_by": user,
    }
    if order.kind == SALES:
        return SalesInvoice.objects.create(customer=order.partner, sales_rep=order.sales_rep, date=today, **common)
    if warehouse is None:
        raise ValidationError({"warehouse": "Choose the warehouse that receives the goods."})
    return PurchaseInvoice.objects.create(supplier=order.partner, invoice_date=today, has_vat=order.has_vat, **common)
