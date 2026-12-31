from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class CostCenter(BaseModel):
    """A project, a department or a shop whose income and expenses a company wants to see apart. Centers form a tree."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="cost_centers")
    parent = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="children")
    code = models.CharField(_("الكود"), max_length=20)
    name = models.CharField(_("الاسم"), max_length=120)
    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("مركز تكلفة")
        verbose_name_plural = _("مراكز التكلفة")
        ordering = ["code"]
        constraints = [
            models.UniqueConstraint(fields=["company", "code"], name="unique_cost_center_code"),
            models.CheckConstraint(condition=Q(parent=None) | ~Q(parent=F("id")), name="cost_center_not_its_own_parent"),
        ]

    def __str__(self):
        return f"{self.code} {self.name}"


class HasCostCenter(models.Model):
    """A document whose journal entry is charged to a cost center, if somebody chose one."""

    cost_center = models.ForeignKey(
        "accounting.CostCenter", on_delete=models.PROTECT, null=True, blank=True, related_name="+", verbose_name=_("مركز التكلفة")
    )

    class Meta:
        abstract = True
