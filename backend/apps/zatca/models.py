from django.core.validators import RegexValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel

# The hash that stands before the first invoice: base64 of the hex SHA-256 of "0".
FIRST_HASH = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=="


class ZatcaUnit(BaseModel):
    """The e-invoicing unit (EGS) of a company: who it is, its keys, and where its chain of invoices stands."""

    class Environment(models.TextChoices):
        SANDBOX = "sandbox", _("تجريبية للمطورين")
        SIMULATION = "simulation", _("محاكاة")
        PRODUCTION = "production", _("فعلية")

    company = models.OneToOneField("core.Company", on_delete=models.CASCADE, related_name="zatca_unit")
    environment = models.CharField(max_length=20, choices=Environment.choices, default=Environment.SIMULATION)
    unit_name = models.CharField(_("اسم الوحدة"), max_length=100, default="Wethaq-1")
    branch_name = models.CharField(_("الفرع"), max_length=100, blank=True)
    industry = models.CharField(_("النشاط"), max_length=100, blank=True)
    street = models.CharField(_("الشارع"), max_length=127, blank=True)
    building_number = models.CharField(_("رقم المبنى"), max_length=4, blank=True, validators=[RegexValidator(r"^\d{4}$")])
    district = models.CharField(_("الحي"), max_length=127, blank=True)
    city = models.CharField(_("المدينة"), max_length=127, blank=True)
    postal_code = models.CharField(_("الرمز البريدي"), max_length=5, blank=True, validators=[RegexValidator(r"^\d{5}$")])

    # Sealed with secrets.seal(). Never returned by the API and never logged.
    private_key = models.TextField(blank=True, editable=False)
    token = models.TextField(blank=True, editable=False)
    secret = models.TextField(blank=True, editable=False)

    certificate_expires = models.DateTimeField(null=True, blank=True, editable=False)
    linked_at = models.DateTimeField(
        null=True, blank=True, editable=False, help_text=_("From this moment every sales invoice is issued to ZATCA.")
    )
    counter = models.PositiveIntegerField(default=0, editable=False, help_text=_("ICV of the last document."))
    last_hash = models.TextField(default=FIRST_HASH, editable=False, help_text=_("PIH of the next document."))

    class Meta:
        verbose_name = _("وحدة الفوترة الإلكترونية")
        verbose_name_plural = _("وحدات الفوترة الإلكترونية")

    def __str__(self):
        return f"{self.company} ({self.environment})"

    @property
    def is_linked(self):
        return self.linked_at is not None


class EInvoice(models.Model):
    """A posted sales invoice or credit note, as it was signed, and what ZATCA said about it. It never changes."""

    class Subtype(models.TextChoices):
        STANDARD = "standard", _("فاتورة ضريبية")
        SIMPLIFIED = "simplified", _("فاتورة ضريبية مبسطة")

    class Status(models.TextChoices):
        WAITING = "waiting", _("بانتظار الإرسال")
        ACCEPTED = "accepted", _("مقبولة")
        WARNED = "warned", _("مقبولة مع تنبيهات")
        REJECTED = "rejected", _("مرفوضة")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="e_invoices")
    unit = models.ForeignKey(ZatcaUnit, on_delete=models.PROTECT, related_name="documents")
    sales_invoice = models.OneToOneField(
        "sales.SalesInvoice", on_delete=models.PROTECT, null=True, blank=True, related_name="e_invoice"
    )
    invoice_return = models.OneToOneField(
        "returns.InvoiceReturn", on_delete=models.PROTECT, null=True, blank=True, related_name="e_invoice"
    )
    subtype = models.CharField(max_length=10, choices=Subtype.choices)
    uuid = models.UUIDField(unique=True)
    counter = models.PositiveIntegerField()
    previous_hash = models.TextField()
    hash = models.TextField()
    xml = models.TextField(help_text=_("The signed document, as it is sent."))
    qr = models.TextField()
    issued_at = models.DateTimeField()

    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING)
    sent_at = models.DateTimeField(null=True, blank=True)
    tries = models.PositiveSmallIntegerField(default=0)
    messages = models.JSONField(default=list, help_text=_("Warnings and errors of ZATCA, or why the last try failed."))
    cleared_xml = models.TextField(blank=True, help_text=_("The invoice with the stamp of ZATCA, for a standard one."))

    class Meta:
        verbose_name = _("فاتورة إلكترونية")
        verbose_name_plural = _("الفواتير الإلكترونية")
        ordering = ["-issued_at", "-counter"]
        constraints = [
            models.UniqueConstraint(fields=["unit", "counter"], name="unique_counter_per_zatca_unit"),
            models.CheckConstraint(
                condition=Q(sales_invoice__isnull=False, invoice_return__isnull=True)
                | Q(sales_invoice__isnull=True, invoice_return__isnull=False),
                name="e_invoice_has_one_document",
            ),
        ]
        indexes = [models.Index(fields=["company", "status"])]

    def __str__(self):
        return f"{self.document} ({self.counter})"

    @property
    def document(self):
        return self.sales_invoice or self.invoice_return

    @property
    def number(self):
        return self.sales_invoice.invoice_number if self.sales_invoice else self.invoice_return.number
