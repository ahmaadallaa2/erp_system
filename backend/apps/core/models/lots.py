"""Lines that name the serial numbers or the batches they move (FEAT-007)."""

from django.db import models


class NamesLots(models.Model):
    """
    What somebody wrote on a draft: `[{"number": "SN-1", "quantity": "1.00", "made_on": null, "expires_on": null}]`.
    Empty for a product that is not tracked. What really moved is in `inventory.MovementLot`, from the posting.
    """

    lots = models.JSONField(default=list, blank=True)

    class Meta:
        abstract = True
