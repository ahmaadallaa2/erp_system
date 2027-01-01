from decimal import Decimal

from django.db import models
from django.db.models import Case, F, OuterRef, Q, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce, Greatest
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence
from apps.core.models.pricing import ZERO, PricedDocument, PricedDocumentLine
from apps.purchases.models import PurchaseInvoiceItem
from apps.sales.models import SalesInvoiceItem
from apps.sales.models.rep_field import HasSalesRep

QUANTITY = models.DecimalField(max_digits=12, decimal_places=2)


class OrderQuerySet(models.QuerySet):
    def with_left(self):
        """`left`: how much of the order is not on an invoice yet, over all its lines."""
        left = (
            OrderLine.objects.with_invoiced()
            .filter(order=OuterRef("pk"))
            .order_by()
            .values("order")
            .annotate(sum=Sum(Greatest(F("quantity") - F("invoiced"), ZERO, output_field=QUANTITY)))
            .values("sum")
        )
        return self.annotate(left=Coalesce(Subquery(left), ZERO, output_field=QUANTITY))


class Order(HasSalesRep, PricedDocument, BaseModel):
    """
    What was agreed before there is an invoice: a quotation to a customer, or a purchase order to a supplier.

    It moves no stock and writes nothing in the books. Its invoices do, and it only knows how much of it they hold.
    """

    class Kind(models.TextChoices):
        SALES = "sales", _("عرض سعر")
        PURCHASES = "purchases", _("أمر شراء")

    class Status(models.TextChoices):
        DRAFT = "draft", _("مسودة")
        OPEN = "open", _("ساري")  # sent to the customer, or approved and sent to the supplier
        CLOSED = "closed", _("مغلق")  # declined, or the rest is not coming

    PREFIX = {Kind.SALES: "QT-", Kind.PURCHASES: "PO-"}

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="orders")
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, related_name="orders")
    kind = models.CharField(_("النوع"), max_length=10, choices=Kind.choices)
    number = models.CharField(_("الرقم"), max_length=50, blank=True)
    partner = models.ForeignKey("partners.Partner", on_delete=models.PROTECT, related_name="orders")
    warehouse = models.ForeignKey(
        "inventory.Warehouse",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="orders",
        help_text=_("The warehouse of its invoices."),
    )
    date = models.DateField(_("التاريخ"), default=timezone.localdate)
    until = models.DateField(
        null=True, blank=True, help_text=_("A quotation: valid until. A purchase order: expected on.")
    )
    status = models.CharField(_("الحالة"), max_length=10, choices=Status.choices, default=Status.DRAFT)
    has_vat = models.BooleanField(
        default=True, help_text=_("Whether the partner's invoice will have VAT, when the company is registered.")
    )
    total_amount = models.DecimalField(_("الإجمالي"), max_digits=12, decimal_places=2, default=ZERO)
    notes = models.TextField(_("ملاحظات"), blank=True)
    opened_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="opened_orders"
    )
    opened_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="closed_orders"
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    closing_reason = models.CharField(max_length=1000, blank=True)

    objects = OrderQuerySet.as_manager()

    class Meta:
        verbose_name = _("عرض سعر أو أمر شراء")
        verbose_name_plural = _("عروض الأسعار وأوامر الشراء")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["branch", "number"], name="unique_order_number_per_branch"),
        ]
        indexes = [models.Index(fields=["company", "kind", "date"])]

    def __str__(self):
        return self.number

    @property
    def is_taxed(self):
        return self.has_vat

    def _items_now(self):
        return list(OrderLine.objects.filter(order=self))

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(
                f"order_{self.kind}_branch_{self.branch_id}", prefix=self.PREFIX[self.kind], padding=5
            )
        super().save(*args, **kwargs)


def _on_invoices(items, link):
    """The quantity of the product on the live invoices of the order, drafts included."""
    return Subquery(
        items.objects.filter(**{f"invoice__{link}__order": OuterRef("order"), "product": OuterRef("product")})
        .exclude(Q(invoice__status="cancelled") | Q(invoice__is_deleted=True))
        .order_by()
        .values("product")
        .annotate(sum=Sum("quantity"))
        .values("sum")
    )


class OrderLineQuerySet(models.QuerySet):
    def with_invoiced(self):
        """`invoiced`: read from the invoices each time, so changing or deleting a draft invoice needs no bookkeeping."""
        return self.annotate(
            invoiced=Coalesce(
                Case(
                    When(order__kind="sales", then=_on_invoices(SalesInvoiceItem, "order_link")),
                    default=_on_invoices(PurchaseInvoiceItem, "order_link"),
                ),
                Value(ZERO),
                output_field=QUANTITY,
            )
        )


class OrderLine(PricedDocumentLine):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("inventory.Product", on_delete=models.PROTECT, related_name="order_lines")
    quantity = models.DecimalField(_("الكمية"), max_digits=10, decimal_places=2)
    unit_price = models.DecimalField(_("سعر الوحدة"), max_digits=10, decimal_places=2)
    line_total = models.DecimalField(_("الإجمالي"), max_digits=12, decimal_places=2, default=ZERO)

    objects = OrderLineQuerySet.as_manager()

    class Meta:
        verbose_name = _("بند")
        verbose_name_plural = _("البنود")
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["order", "product"], name="order_names_a_product_once"),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="ordered_quantity_is_positive"),
        ]

    @property
    def invoice(self):
        """The document, by the name the shared pricing code uses."""
        return self.order

    @property
    def left(self) -> Decimal:
        """Needs `with_invoiced`."""
        return max(self.quantity - self.invoiced, ZERO)


class OrderInvoice(models.Model):
    """An invoice that was made from an order."""

    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="invoices")
    sales_invoice = models.OneToOneField(
        "sales.SalesInvoice", on_delete=models.CASCADE, null=True, blank=True, related_name="order_link"
    )
    purchase_invoice = models.OneToOneField(
        "purchases.PurchaseInvoice", on_delete=models.CASCADE, null=True, blank=True, related_name="order_link"
    )

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(sales_invoice__isnull=False, purchase_invoice__isnull=True)
                | Q(sales_invoice__isnull=True, purchase_invoice__isnull=False),
                name="order_link_has_one_invoice",
            )
        ]

    @property
    def invoice(self):
        return self.sales_invoice or self.purchase_invoice

    @property
    def is_live(self) -> bool:
        return self.invoice.status != "cancelled" and not self.invoice.is_deleted
