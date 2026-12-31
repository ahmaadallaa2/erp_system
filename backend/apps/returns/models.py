from decimal import Decimal

from django.db import models
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence
from apps.core.models.lots import NamesLots
from apps.core.models.pricing import ZERO, TaxCategory, cents
from apps.sales.models.rep_field import HasSalesRep


class InvoiceReturn(HasSalesRep, BaseModel):
    """
    Goods of a posted invoice that go back, all or some: a credit note to a customer, or a return to a supplier.

    It keeps its own date and its own VAT, and the invoice remembers how much of it came back.
    """

    class Kind(models.TextChoices):
        SALES = "sales", _("مرتجع مبيعات")
        PURCHASES = "purchases", _("مرتجع مشتريات")

    class Status(models.TextChoices):
        DRAFT = "draft", _("مسودة")
        POSTED = "posted", _("مرحّل")

    PREFIX = {Kind.SALES: "CN-", Kind.PURCHASES: "DN-"}

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="invoice_returns")
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, related_name="invoice_returns")
    kind = models.CharField(_("النوع"), max_length=10, choices=Kind.choices)
    number = models.CharField(_("رقم المرتجع"), max_length=50, blank=True)
    sales_invoice = models.ForeignKey(
        "sales.SalesInvoice", on_delete=models.PROTECT, null=True, blank=True, related_name="returns"
    )
    purchase_invoice = models.ForeignKey(
        "purchases.PurchaseInvoice", on_delete=models.PROTECT, null=True, blank=True, related_name="returns"
    )
    warehouse = models.ForeignKey(
        "inventory.Warehouse",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="invoice_returns",
        help_text=_("Where the goods came back to, or left from. Empty: the goods did not move."),
    )
    date = models.DateField(_("التاريخ"), default=timezone.localdate)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    reason = models.CharField(_("السبب"), max_length=1000)
    tax_amount = models.DecimalField(_("الضريبة"), max_digits=12, decimal_places=2, default=ZERO)
    total_amount = models.DecimalField(_("الإجمالي"), max_digits=12, decimal_places=2, default=ZERO)
    journal_entry = models.OneToOneField(
        "accounting.JournalEntry", on_delete=models.PROTECT, null=True, blank=True, related_name="invoice_return"
    )
    stock_transaction = models.OneToOneField(
        "inventory.StockTransaction", on_delete=models.PROTECT, null=True, blank=True, related_name="invoice_return"
    )
    posted_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="posted_invoice_returns"
    )
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = _("مرتجع")
        verbose_name_plural = _("المرتجعات")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["branch", "number"], name="unique_return_number_per_branch"),
            models.CheckConstraint(
                condition=Q(kind="sales", sales_invoice__isnull=False, purchase_invoice__isnull=True)
                | Q(kind="purchases", purchase_invoice__isnull=False, sales_invoice__isnull=True),
                name="return_has_the_invoice_of_its_kind",
            ),
        ]
        indexes = [models.Index(fields=["company", "kind", "date"])]

    def __str__(self):
        return self.number

    @property
    def invoice(self):
        return self.sales_invoice if self.kind == self.Kind.SALES else self.purchase_invoice

    @property
    def partner(self):
        return self.invoice.customer if self.kind == self.Kind.SALES else self.invoice.supplier

    @property
    def net_amount(self) -> Decimal:
        return self.total_amount - self.tax_amount

    def tax_lines(self, lines=None):
        """The amount and the VAT of each category, as on an invoice."""
        groups = {}
        for line in self.lines.all() if lines is None else lines:
            if line.tax_category:
                key = (line.tax_category, line.tax_rate)
                groups[key] = groups.get(key, ZERO) + line.net_amount
        rows = [
            {"category": category, "rate": rate, "taxable": taxable, "tax": cents(taxable * rate / 100)}
            for (category, rate), taxable in sorted(groups.items())
        ]
        # The last return of an invoice takes back exactly the VAT that is left, so the pieces add up to the whole.
        gap = self.tax_amount - sum((row["tax"] for row in rows), ZERO)
        for row in rows:
            if row["category"] == TaxCategory.STANDARD:
                row["tax"] += gap
                break
        return rows

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(
                f"return_{self.kind}_branch_{self.branch_id}", prefix=self.PREFIX[self.kind], padding=5
            )
        super().save(*args, **kwargs)


class InvoiceReturnLine(NamesLots):
    invoice_return = models.ForeignKey(InvoiceReturn, on_delete=models.CASCADE, related_name="lines")
    sales_item = models.ForeignKey(
        "sales.SalesInvoiceItem", on_delete=models.PROTECT, null=True, blank=True, related_name="returned"
    )
    purchase_item = models.ForeignKey(
        "purchases.PurchaseInvoiceItem", on_delete=models.PROTECT, null=True, blank=True, related_name="returned"
    )
    product = models.ForeignKey("inventory.Product", on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(_("الكمية"), max_digits=10, decimal_places=2)
    net_amount = models.DecimalField(
        _("القيمة قبل الضريبة"), max_digits=12, decimal_places=2, help_text=_("After the discounts of the invoice.")
    )
    tax_category = models.CharField(max_length=1, choices=TaxCategory.choices, blank=True, default="")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=ZERO)

    class Meta:
        verbose_name = _("بند مرتجع")
        verbose_name_plural = _("بنود المرتجع")
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="returned_quantity_is_positive"),
            models.CheckConstraint(
                condition=Q(sales_item__isnull=False, purchase_item__isnull=True)
                | Q(sales_item__isnull=True, purchase_item__isnull=False),
                name="return_line_has_one_item",
            ),
        ]

    @property
    def item(self):
        return self.sales_item or self.purchase_item
