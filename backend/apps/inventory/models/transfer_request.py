from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence
from apps.core.models.lots import NamesLots


class TransferRequest(BaseModel):
    """
    Asks the keeper of a warehouse to move stock to another one. It moves nothing itself: when it is approved, a
    posted transfer (StockTransaction) is made from it, and that document is what changes the balances.
    """

    class Status(models.TextChoices):
        PENDING = "pending", _("بانتظار الموافقة")
        APPROVED = "approved", _("تم التحويل")
        REJECTED = "rejected", _("مرفوض")
        WITHDRAWN = "withdrawn", _("مسحوب")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="transfer_requests")
    number = models.CharField(max_length=50, blank=True)
    source_warehouse = models.ForeignKey(
        "inventory.Warehouse", on_delete=models.PROTECT, related_name="requested_transfers_out"
    )
    destination_warehouse = models.ForeignKey(
        "inventory.Warehouse", on_delete=models.PROTECT, related_name="requested_transfers_in"
    )
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    requested_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, related_name="transfer_requests"
    )
    decided_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="decided_transfer_requests"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    reason = models.TextField(blank=True)
    transfer = models.OneToOneField(
        "inventory.StockTransaction", on_delete=models.PROTECT, null=True, blank=True, related_name="transfer_request"
    )

    class Meta:
        verbose_name = _("طلب تحويل")
        verbose_name_plural = _("طلبات التحويل")
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_transfer_request_number"),
            models.CheckConstraint(
                condition=~Q(source_warehouse=F("destination_warehouse")), name="transfer_request_two_warehouses"
            ),
            models.CheckConstraint(
                condition=Q(status="approved", transfer__isnull=False) | (~Q(status="approved") & Q(transfer__isnull=True)),
                name="transfer_request_approved_has_transfer",
            ),
        ]

    def __str__(self):
        return self.number

    def clean(self):
        super().clean()
        for warehouse in (self.source_warehouse, self.destination_warehouse):
            if warehouse.company_id != self.company_id:
                raise ValidationError(_("المخزن لا يتبع نفس الشركة."))

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(f"transfer_request_comp_{self.company_id}", prefix="TRQ-", padding=5)
        self.full_clean(validate_constraints=False)
        super().save(*args, **kwargs)


class TransferRequestLine(NamesLots):
    request = models.ForeignKey(TransferRequest, on_delete=models.CASCADE, related_name="lines")
    position = models.PositiveSmallIntegerField()
    product = models.ForeignKey("inventory.Product", on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["request", "product"], name="unique_product_per_transfer_request"),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="transfer_request_quantity_positive"),
        ]
