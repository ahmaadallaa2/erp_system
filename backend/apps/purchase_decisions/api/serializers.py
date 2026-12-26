"""The shapes of frontend/docs/decision-api-contract.md."""

from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.inventory.models import Warehouse
from apps.users.roles import scope_queryset_to_user_branch

from ..models import DecisionLine, Proposal, PurchaseDecision
from ..services import MAX_LINES


def money(**options):
    return serializers.DecimalField(max_digits=14, decimal_places=2, **options)


def quantity(**options):
    return serializers.DecimalField(max_digits=12, decimal_places=2, **options)


# ---------------------------------------------------------------- what the client sends


class WarehouseField(serializers.PrimaryKeyRelatedField):
    """A warehouse outside the user's scope does not exist for them."""

    def get_queryset(self):
        user = self.context["request"].user
        mine = Warehouse.objects.filter(company=user.company, is_active=True)
        return scope_queryset_to_user_branch(mine, user, "branch_id")


class NewLineSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    lead_time_days = serializers.IntegerField(min_value=0, max_value=999)
    minimum_order = quantity(min_value=Decimal(0), allow_null=True, default=None)


class NewDecisionSerializer(serializers.Serializer):
    warehouse = WarehouseField(queryset=Warehouse.objects.none())
    budget = money(min_value=Decimal("0.01"))
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    lines = NewLineSerializer(many=True, allow_empty=False, max_length=MAX_LINES)


class LineQuantitySerializer(serializers.Serializer):
    line = serializers.UUIDField()
    quantity = quantity(min_value=Decimal(0))


class OwnPlanSerializer(serializers.Serializer):
    lines = LineQuantitySerializer(many=True, allow_empty=False)


class ForecastSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    value = quantity(min_value=Decimal(0))


class RecalculateSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    forecasts = ForecastSerializer(many=True, allow_empty=False)


class DecideSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    action = serializers.ChoiceField(["accept", "edit", "reject"])
    reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=2000)
    lines = LineQuantitySerializer(many=True, required=False)

    def validate(self, attrs):
        edit = attrs["action"] == "edit"
        if attrs["action"] != "accept" and not attrs["reason"]:
            raise serializers.ValidationError({"reason": ["This field is required."]})
        if edit and "lines" not in attrs:
            raise serializers.ValidationError({"lines": ["This field is required."]})
        if not edit and "lines" in attrs:
            raise serializers.ValidationError({"lines": ["Quantities belong to an edit only."]})
        return attrs


# ---------------------------------------------------------------- what the client reads


class PersonSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.SerializerMethodField()

    def get_name(self, user) -> str:
        return user.full_name or user.email


class PlaceSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()


class RangeSerializer(serializers.Serializer):
    low = quantity()
    expected = quantity()
    high = quantity()


class _ProductSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    sku = serializers.CharField()
    unit = serializers.CharField(source="unit.name")


class DecisionLineSerializer(serializers.ModelSerializer):
    product = _ProductSerializer()

    class Meta:
        model = DecisionLine
        fields = ["id", "product", "lead_time_days", "minimum_order", "stock_now", "unit_cost"]


class PlanLineSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    quantity = quantity()
    total = money()


class OwnPlanReplySerializer(serializers.Serializer):
    saved_at = serializers.DateTimeField()
    total = money()
    budget_left = money()
    lines = PlanLineSerializer(many=True)


class DecisionReplySerializer(serializers.Serializer):
    action = serializers.ChoiceField(["accept", "edit", "reject"])
    reason = serializers.CharField()
    decided_at = serializers.DateTimeField()
    decided_by = PersonSerializer()
    total = money()
    budget_left = money()
    lines = PlanLineSerializer(many=True)


class ProposalLineSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    forecast = RangeSerializer()
    forecast_source = serializers.ChoiceField(["system", "owner"])
    system_forecast = serializers.CharField()
    quantity = serializers.CharField()
    total = serializers.CharField()
    reasons = serializers.ListField(child=serializers.CharField())


class ProposalSerializer(serializers.ModelSerializer):
    lines = serializers.JSONField()

    class Meta:
        model = Proposal
        fields = ["revision", "calculated_at", "range_percent", "budget_used", "budget_left", "lines"]


class ScenarioLineSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    quantity = serializers.CharField()
    days_out_of_stock = RangeSerializer()
    stock_left = RangeSerializer()


class ScenarioSerializer(serializers.Serializer):
    key = serializers.ChoiceField(["proposal", "own", "nothing"])
    days_out_of_stock = RangeSerializer()
    stock_left = RangeSerializer(allow_null=True)
    cash_tied_up = RangeSerializer()
    lines = ScenarioLineSerializer(many=True)


ACTIONS = {"accepted": "accept", "edited": "edit", "rejected": "reject"}


class PurchaseDecisionSerializer(serializers.ModelSerializer):
    created_by = PersonSerializer()
    warehouse = PlaceSerializer()
    lines = DecisionLineSerializer(many=True)
    own_plan = serializers.SerializerMethodField()
    proposal = serializers.SerializerMethodField()
    scenarios = serializers.SerializerMethodField()
    decision = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseDecision
        fields = [
            "id", "number", "status", "created_at", "created_by", "warehouse", "budget", "start_date", "end_date",
            "lines", "own_plan", "proposal", "scenarios", "decision",
        ]  # fmt: skip

    def _latest(self, decision):
        return next(iter(decision.proposals.all()), None)

    def _plan(self, decision, name):
        """Quantities someone chose, with their cost. After a reject there are none."""
        chosen = [(line, getattr(line, name)) for line in decision.lines.all() if getattr(line, name) is not None]
        rows = [{"line": line.pk, "quantity": units, "total": line.cost_of(units)} for line, units in chosen]
        total = sum((row["total"] for row in rows), Decimal("0.00"))
        return {"lines": rows, "total": total, "budget_left": decision.budget - total}

    @extend_schema_field(OwnPlanReplySerializer(allow_null=True))
    def get_own_plan(self, decision):
        if decision.own_plan_saved_at is None:
            return None
        plan = self._plan(decision, "own_quantity")
        return OwnPlanReplySerializer(plan | {"saved_at": decision.own_plan_saved_at}).data

    @extend_schema_field(ProposalSerializer(allow_null=True))
    def get_proposal(self, decision):
        latest = self._latest(decision)
        return latest and ProposalSerializer(latest).data

    @extend_schema_field(ScenarioSerializer(many=True, allow_null=True))
    def get_scenarios(self, decision):
        latest = self._latest(decision)
        return latest and latest.scenarios

    @extend_schema_field(DecisionReplySerializer(allow_null=True))
    def get_decision(self, decision):
        if decision.decided_at is None:
            return None
        about = {name: getattr(decision, name) for name in ("reason", "decided_at", "decided_by")}
        plan = self._plan(decision, "final_quantity")
        return DecisionReplySerializer(plan | about | {"action": ACTIONS[decision.status]}).data


class DecisionRowSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source="warehouse.name")
    created_by_name = serializers.SerializerMethodField()
    decided_by_name = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseDecision
        fields = [
            "id", "number", "status", "budget", "warehouse_name", "start_date", "end_date", "created_at",
            "created_by_name", "decided_at", "decided_by_name",
        ]  # fmt: skip

    def get_created_by_name(self, decision) -> str:
        return PersonSerializer(decision.created_by).data["name"]

    def get_decided_by_name(self, decision) -> str | None:
        return decision.decided_by and PersonSerializer(decision.decided_by).data["name"]


class MeasureSerializer(serializers.Serializer):
    expected = RangeSerializer(allow_null=True)
    actual = money(allow_null=True)
    position = serializers.ChoiceField(["below", "within", "above"], allow_null=True)


class OutcomeLineSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    days_out_of_stock = MeasureSerializer()
    stock_left = MeasureSerializer()


class OutcomeSerializer(serializers.Serializer):
    state = serializers.ChoiceField(["not_due", "measured"])
    measure_on = serializers.DateField()
    measured_at = serializers.DateTimeField(allow_null=True)
    basis = serializers.ChoiceField(["proposal", "edited", "nothing"])
    days_out_of_stock = MeasureSerializer()
    stock_left = MeasureSerializer()
    cash_tied_up = MeasureSerializer()
    lines = OutcomeLineSerializer(many=True)
