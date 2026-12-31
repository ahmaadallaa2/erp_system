from decimal import ROUND_HALF_UP, Decimal

from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.models.units import InUnit

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def cents(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


class TaxCategory(models.TextChoices):
    """The VAT categories of ZATCA, by their code in an e-invoice."""

    STANDARD = "S", _("خاضع للضريبة")
    ZERO = "Z", _("ضريبة صفرية")
    EXEMPT = "E", _("معفى من الضريبة")


class TaxReason(models.TextChoices):
    """Why a product has no VAT, by the code ZATCA wants on the invoice (BT-121)."""

    EXPORT_GOODS = "VATEX-SA-32", "Export of goods"
    EXPORT_SERVICES = "VATEX-SA-33", "Export of services"
    MEDICINES = "VATEX-SA-35", "Medicines and medical equipment"
    METALS = "VATEX-SA-36", "Qualifying metals"
    EDUCATION = "VATEX-SA-EDU", "Private education to citizen"
    HEALTH = "VATEX-SA-HEA", "Private healthcare to citizen"
    FINANCIAL = "VATEX-SA-29", "Financial services mentioned in Article 29 of the VAT Regulations"
    LIFE_INSURANCE = "VATEX-SA-29-7", "Life insurance services mentioned in Article 29 of the VAT Regulations"
    REAL_ESTATE = "VATEX-SA-30", "Real estate transactions mentioned in Article 30 of the VAT Regulations"


class PricedDocument(models.Model):
    """
    The money of an invoice, a quotation or a purchase order.

    total_amount = the lines after every discount + what is added to them + VAT. It is what the partner pays. Sales
    and purchases as a measure are `total_amount - tax_amount`: see NET.
    """

    discount_amount = models.DecimalField(
        _("خصم على الفاتورة"),
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        help_text=_("قبل الضريبة. يوزَّع على البنود بنسبة قيمتها."),
    )
    tax_amount = models.DecimalField(
        _("ضريبة القيمة المضافة"), max_digits=12, decimal_places=2, default=ZERO, editable=False
    )

    class Meta:
        abstract = True

    # What a purchase adds to the goods: shipping and clearance. A sale adds nothing.
    added_cost = ZERO
    # Whether VAT is on this invoice at all, when the company is registered.
    is_taxed = True

    @property
    def net_amount(self) -> Decimal:
        """The invoice as it was written; what came back later is in `returned_amount`."""
        return self.total_amount - self.tax_amount

    def recalculate(self):
        """Works out the lines, the VAT and the total again, and saves what changed."""
        items = self._items_now()
        # Nearly every line changes nothing but the sum, and the lines of a big invoice are saved one by one.
        plain = not self.discount_amount and not any(item.discount_share or item.tax_rate for item in items)
        if not plain:
            self._share_discount(items)
        self.tax_amount = sum((row["tax"] for row in self.tax_lines(items)), ZERO)
        self.total_amount = cents(sum((item.line_total for item in items), ZERO) + self.added_cost + self.tax_amount)
        self.save(update_fields=["total_amount", "tax_amount", "updated_at"])

    def _items_now(self):
        """The lines as they are saved, not as they were read with the invoice."""
        return list(self.items.model.objects.filter(invoice=self))

    def _share_discount(self, items):
        """Each line takes its part of the discount of the invoice; the largest one takes what rounding leaves."""
        values = {item.pk: item.value_after_own_discount for item in items}
        whole = sum(values.values(), ZERO)
        discount = min(self.discount_amount, whole)
        left, changed = discount, []
        for n, item in enumerate(sorted(items, key=lambda i: (values[i.pk], str(i.pk))), start=1):
            share = left if n == len(items) else cents(discount * values[item.pk] / whole) if whole else ZERO
            left -= share
            total = values[item.pk] - share
            if (item.discount_share, item.line_total) != (share, total):
                item.discount_share, item.line_total = share, total
                changed.append(item)
        if changed:
            type(changed[0]).objects.bulk_update(changed, ["discount_share", "line_total"])

    def tax_lines(self, items=None):
        """The taxable amount and the VAT of each category and rate, worked out on the sum as ZATCA asks (BR-S-09)."""
        groups = {}
        for item in self._items_now() if items is None else items:
            if item.tax_category:
                key = (item.tax_category, item.tax_rate)
                groups[key] = groups.get(key, ZERO) + item.line_total
        if groups and self.added_cost:
            rate = self.company.vat_rate
            key = (TaxCategory.STANDARD.value, rate)
            groups[key] = groups.get(key, ZERO) + self.added_cost
        return [
            {"category": category, "rate": rate, "taxable": taxable, "tax": cents(taxable * rate / 100)}
            for (category, rate), taxable in sorted(groups.items())
        ]


class PricedInvoice(PricedDocument):
    """The money of an invoice, which can also be paid and returned."""

    returned_amount = models.DecimalField(
        _("المرتجع شامل الضريبة"), max_digits=12, decimal_places=2, default=ZERO, editable=False
    )
    returned_tax = models.DecimalField(
        _("ضريبة المرتجع"), max_digits=12, decimal_places=2, default=ZERO, editable=False
    )

    class Meta:
        abstract = True

    @property
    def amount_due(self) -> Decimal:
        return self.total_amount - self.returned_amount - self.amount_paid

    @property
    def payment_status(self) -> str:
        if self.returned_amount and self.amount_due <= ZERO:
            return "paid"
        if self.amount_paid <= ZERO:
            return "unpaid"
        return "paid" if self.amount_due <= ZERO else "partially_paid"


class PricedDocumentLine(InUnit):
    """
    The money of a line: line_total = quantity x price - its own discount - its share of the invoice's.

    A line in another unit keeps the price of that unit too. Its value comes from what was typed, because 100 for a
    carton of 12 is no price in cents for a piece: `unit_price` is then the nearest one, for showing.
    """

    entered_price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)]
    )

    discount_percent = models.DecimalField(
        _("نسبة الخصم"),
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("100"))],
    )
    discount_share = models.DecimalField(
        _("نصيب السطر من خصم الفاتورة"), max_digits=12, decimal_places=2, default=ZERO, editable=False
    )
    tax_category = models.CharField(
        _("فئة الضريبة"),
        max_length=1,
        choices=TaxCategory.choices,
        blank=True,
        default="",
        editable=False,
        help_text=_("Empty: the company was not registered for VAT."),
    )
    tax_rate = models.DecimalField(_("نسبة الضريبة"), max_digits=5, decimal_places=2, default=ZERO, editable=False)

    class Meta:
        abstract = True

    @property
    def gross_value(self):
        if self.unit_id:
            return cents(self.entered_quantity * self.entered_price)
        return cents((self.quantity or ZERO) * (self.unit_price or ZERO))

    @property
    def value_after_own_discount(self):
        return self.gross_value - cents(self.gross_value * (self.discount_percent or ZERO) / 100)

    @property
    def tax_amount(self) -> Decimal:
        """The VAT of the line alone, to show beside it. The VAT of the invoice is worked out on the sum."""
        return cents(self.line_total * self.tax_rate / 100)

    def take_unit(self):
        super().take_unit()
        if self.unit_id is None:
            self.entered_price = None
        elif self.entered_price is None:
            raise ValidationError({"entered_price": "Enter the price of the unit."})
        else:
            self.unit_price = cents(self.entered_price / self.unit_factor)

    def set_tax(self):
        company = self.invoice.company
        taxed = company.vat_registered and self.invoice.is_taxed
        self.tax_category = self.product.tax_category if taxed else ""
        self.tax_rate = company.vat_rate if self.tax_category == TaxCategory.STANDARD else ZERO

    def price(self):
        self.set_tax()
        self.line_total = self.value_after_own_discount - (self.discount_share or ZERO)


class PricedLine(PricedDocumentLine):
    """The money of an invoice line, which can also be returned."""

    returned_quantity = models.DecimalField(
        _("الكمية المرتجعة"), max_digits=10, decimal_places=2, default=ZERO, editable=False
    )
    returned_net = models.DecimalField(
        _("قيمة المرتجع قبل الضريبة"), max_digits=12, decimal_places=2, default=ZERO, editable=False
    )

    class Meta:
        abstract = True


# Sales or purchases as a measure, for a query: without VAT, after discounts and returns. A return counts on the day of
# its invoice, as a cancellation does; the ledger and the VAT return go by the day of the return itself.
NET = F("total_amount") - F("tax_amount") - F("returned_amount") + F("returned_tax")
LINE_NET = F("line_total") - F("returned_net")
LINE_QUANTITY = F("quantity") - F("returned_quantity")
# What is still to be paid on a posted invoice.
DUE = F("total_amount") - F("returned_amount") - F("amount_paid")
UNPAID = Q(amount_paid__lt=F("total_amount") - F("returned_amount"))


def check_discount(invoice, items):
    if invoice.discount_amount > sum((item.value_after_own_discount for item in items), ZERO):
        raise ValidationError({"discount_amount": "The discount is more than the value of the lines."})


def reprice_drafts(company):
    """After the company registers for VAT, or its rate changes: drafts follow, posted invoices never do."""
    from apps.purchases.models import PurchaseInvoice
    from apps.sales.models import SalesInvoice

    for model in (SalesInvoice, PurchaseInvoice):
        # Locked: a draft that is being posted at this moment is left out once it is posted.
        # By id, as a line that moves between two drafts locks them.
        drafts = model.objects.select_for_update(no_key=True).filter(company=company, status="draft").order_by("pk")
        for invoice in drafts.iterator():
            invoice.company = company
            reprice(invoice)


def reprice(invoice):
    """Sets the VAT of every line again, then the totals."""
    items = list(invoice.items.model.objects.filter(invoice=invoice).select_related("product"))
    for item in items:
        item.invoice = invoice
        item.price()
    if items:
        type(items[0]).objects.bulk_update(items, ["tax_category", "tax_rate", "line_total"])
    invoice.recalculate()
