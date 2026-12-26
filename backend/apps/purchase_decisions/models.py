"""The record of a purchase decision: what was asked, what the owner planned alone, what was proposed, what was decided.

Plain models, not BaseModel: that one writes an AuditLog row with every field on every save, and here a row holds half
a year of daily figures. These tables are a log themselves. People, products and places are protected from deletion.
"""

import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import F, Q


def money(**options):
    return models.DecimalField(max_digits=14, decimal_places=2, **options)


def quantity(**options):
    return models.DecimalField(max_digits=12, decimal_places=2, **options)


def link(to, **options):
    return models.ForeignKey(to, on_delete=models.PROTECT, related_name="+", **options)


class PurchaseDecision(models.Model):
    class Status(models.TextChoices):
        AWAITING = "awaiting_own_plan"
        PROPOSED = "proposed"
        ACCEPTED = "accepted"
        EDITED = "edited"
        REJECTED = "rejected"

    OPEN = (Status.AWAITING, Status.PROPOSED)
    FINAL = (Status.ACCEPTED, Status.EDITED, Status.REJECTED)

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    company = link("core.Company")
    branch = link("core.Branch")
    warehouse = link("inventory.Warehouse")
    number = models.CharField(max_length=50)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AWAITING)

    budget = money()
    as_of = models.DateField(help_text="The day the stock, the costs and the past sales stand for.")
    start_date = models.DateField()
    end_date = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = link(settings.AUTH_USER_MODEL)

    own_plan_saved_at = models.DateTimeField(null=True)

    reason = models.TextField(blank=True)
    decided_at = models.DateTimeField(null=True)
    decided_by = link(settings.AUTH_USER_MODEL, null=True)
    # The scenario of the quantities that were chosen, in the shape of the contract. The outcome is compared with it.
    expected = models.JSONField(null=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["company", "-created_at"], name="purchase_dec_company")]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="purchase_dec_number"),
            models.CheckConstraint(condition=Q(budget__gt=0), name="purchase_dec_budget"),
            models.CheckConstraint(
                condition=Q(start_date__gte=F("as_of"), end_date__gte=F("start_date")), name="purchase_dec_period"
            ),
            models.CheckConstraint(
                condition=Q(status="awaiting_own_plan", own_plan_saved_at__isnull=True, decided_at__isnull=True)
                | Q(status="proposed", own_plan_saved_at__isnull=False, decided_at__isnull=True)
                | Q(
                    status__in=("accepted", "edited", "rejected"),
                    own_plan_saved_at__isnull=False,
                    decided_at__isnull=False,
                    decided_by__isnull=False,
                    expected__isnull=False,
                ),
                name="purchase_dec_steps",
            ),
        ]

    def __str__(self):
        return self.number


class DecisionLine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    decision = models.ForeignKey(PurchaseDecision, on_delete=models.CASCADE, related_name="lines")
    position = models.PositiveSmallIntegerField()
    product = link("inventory.Product")
    lead_time_days = models.PositiveSmallIntegerField()
    minimum_order = quantity(null=True)
    stock_now = quantity()
    unit_cost = money()
    # [sold, stock at the end] of each day before `as_of`, oldest first. Kept, so that a new calculation reads the same
    # past even when documents are posted or cancelled meanwhile.
    history = models.JSONField()
    own_quantity = quantity(null=True)
    final_quantity = quantity(null=True)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["decision", "product"], name="purchase_dec_line_product"),
            models.UniqueConstraint(fields=["decision", "position"], name="purchase_dec_line_position"),
            models.CheckConstraint(
                condition=Q(unit_cost__gt=0, stock_now__gte=0)
                & (Q(minimum_order__isnull=True) | Q(minimum_order__gte=0))
                & (Q(own_quantity__isnull=True) | Q(own_quantity__gte=0))
                & (Q(final_quantity__isnull=True) | Q(final_quantity__gte=0)),
                name="purchase_dec_line_numbers",
            ),
        ]

    def cost_of(self, units: Decimal) -> Decimal:
        return (units * self.unit_cost).quantize(Decimal("0.01"), rounding="ROUND_HALF_UP")


class Proposal(models.Model):
    """One revision, exactly as the owner saw it. It is never changed; a new forecast makes a new revision."""

    decision = models.ForeignKey(PurchaseDecision, on_delete=models.CASCADE, related_name="proposals")
    revision = models.PositiveIntegerField()
    calculated_at = models.DateTimeField(auto_now_add=True)
    calculated_by = link(settings.AUTH_USER_MODEL)
    range_percent = models.PositiveSmallIntegerField(null=True)
    budget_used = money()
    budget_left = money()
    lines = models.JSONField()  # `proposal.lines` of the contract
    scenarios = models.JSONField()  # `scenarios` of the contract

    class Meta:
        ordering = ["-revision"]
        constraints = [models.UniqueConstraint(fields=["decision", "revision"], name="purchase_dec_revision")]
