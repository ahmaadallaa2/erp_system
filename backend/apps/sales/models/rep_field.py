from django.db import models
from django.utils.translation import gettext_lazy as _


class HasSalesRep(models.Model):
    """A document that a sales rep brought in. Empty on documents from before the company had reps."""

    sales_rep = models.ForeignKey(
        "sales.SalesRep",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
        verbose_name=_("مندوب المبيعات"),
    )

    class Meta:
        abstract = True
