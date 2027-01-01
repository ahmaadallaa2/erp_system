from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class StockLot(BaseModel):
    """One piece with a serial number, or one batch with its dates. The product says which of the two."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="stock_lots")
    product = models.ForeignKey("inventory.Product", on_delete=models.PROTECT, related_name="lots")
    number = models.CharField(_("الرقم"), max_length=100)
    # What makes two numbers one: see `lots.key`. Kept, so that the database and the code cannot differ on it.
    key = models.CharField(max_length=300, editable=False)
    is_serial = models.BooleanField(default=False)
    made_on = models.DateField(_("تاريخ الإنتاج"), null=True, blank=True)
    expires_on = models.DateField(_("تاريخ الانتهاء"), null=True, blank=True)

    class Meta:
        verbose_name = _("رقم تتبع")
        verbose_name_plural = _("أرقام التتبع")
        ordering = ["number"]
        constraints = [
            models.UniqueConstraint(fields=["product", "key"], name="unique_lot_number_per_product"),
            models.CheckConstraint(
                condition=Q(made_on=None) | Q(expires_on=None) | Q(expires_on__gte=F("made_on")), name="lot_expires_after_it_was_made"
            ),
        ]
        indexes = [models.Index(fields=["company", "expires_on"], name="lot_expiry", condition=Q(expires_on__isnull=False))]

    def __str__(self):
        return self.number


class LotBalance(models.Model):
    """How much of a lot a warehouse holds. The database itself refuses a serial number in two places."""

    lot = models.ForeignKey(StockLot, on_delete=models.CASCADE, related_name="balances")
    warehouse = models.ForeignKey("inventory.Warehouse", on_delete=models.PROTECT, related_name="lot_balances")
    is_serial = models.BooleanField(default=False)
    quantity = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # When the people of this warehouse were told that it expires soon.
    told_on = models.DateField(null=True, blank=True, editable=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["lot", "warehouse"], name="one_balance_per_lot_and_warehouse"),
            models.UniqueConstraint(fields=["lot"], condition=Q(is_serial=True, quantity__gt=0), name="serial_in_one_place"),
            models.CheckConstraint(condition=Q(quantity__gte=0), name="lot_balance_not_negative"),
            models.CheckConstraint(condition=Q(is_serial=False) | Q(quantity__in=[0, 1]), name="serial_is_one_piece"),
        ]


class MovementLot(models.Model):
    """What a posted stock document moved of each lot. It is the history of the lot, and does not change."""

    movement = models.ForeignKey("inventory.StockMovement", on_delete=models.CASCADE, related_name="moved_lots")
    lot = models.ForeignKey(StockLot, on_delete=models.PROTECT, related_name="movements")
    quantity = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["movement", "lot"], name="one_row_per_movement_and_lot"),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="moved_lot_is_positive"),
        ]
