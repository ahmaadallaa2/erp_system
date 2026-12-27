from decimal import Decimal

from rest_framework import serializers

from apps.accounting.models import Account
from apps.accounting.services.entries import check_money_account
from apps.owners.models import Distribution, Movement, Owner, Share, ShareTable

MONEY = {"max_digits": 12, "decimal_places": 2}
PERCENT = {"max_digits": 7, "decimal_places": 4}


def _of_company(model, **filters):
    """A record of the company of the user. A stranger's id is answered as one that does not exist."""

    class Field(serializers.PrimaryKeyRelatedField):
        def get_queryset(self):
            return model.objects.filter(company=self.context["request"].user.company, **filters)

    return Field


OwnerField = _of_company(Owner)
AccountField = _of_company(Account, is_deleted=False)


class OwnerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Owner
        fields = ["id", "name", "phone", "agreed_capital", "opening_capital", "notes"]

    def validate(self, attrs):
        company = self.context["request"].user.company
        same = Owner.objects.filter(company=company, name=attrs.get("name", ""))
        if same.exclude(pk=self.instance and self.instance.pk).exists():
            raise serializers.ValidationError({"name": "There is an owner with this name."})
        agreed, opening = (attrs.get(f, getattr(self.instance, f, 0)) for f in ("agreed_capital", "opening_capital"))
        if opening < 0:
            raise serializers.ValidationError({"opening_capital": "The amount cannot be negative."})
        if agreed < opening:
            raise serializers.ValidationError({"agreed_capital": "The agreed capital is less than what was paid in."})
        return attrs

    def create(self, validated_data):
        user = self.context["request"].user
        return Owner.objects.create(company=user.company, created_by=user, **validated_data)


class OwnerRowSerializer(serializers.Serializer):
    """An owner with what they hold, paid and have coming."""

    id = serializers.UUIDField(source="owner.id")
    name = serializers.CharField(source="owner.name")
    phone = serializers.CharField(source="owner.phone")
    notes = serializers.CharField(source="owner.notes")
    ownership = serializers.DecimalField(**PERCENT)
    profit = serializers.DecimalField(**PERCENT)
    agreed_capital = serializers.DecimalField(source="owner.agreed_capital", **MONEY)
    opening_capital = serializers.DecimalField(source="owner.opening_capital", **MONEY)
    paid = serializers.DecimalField(**MONEY, help_text="Capital paid in, less what was paid back.")
    left = serializers.DecimalField(**MONEY, help_text="Agreed capital that is not paid yet.")
    entitled = serializers.DecimalField(**MONEY, help_text="Profit of approved distributions.")
    withdrawn = serializers.DecimalField(**MONEY)
    balance = serializers.DecimalField(**MONEY, help_text="What the company owes the owner. Below zero: they owe it.")


class _BooksSerializer(serializers.Serializer):
    capital = serializers.DecimalField(**MONEY)
    capital_difference = serializers.DecimalField(**MONEY, help_text="Books less owners. Zero when both agree.")
    current = serializers.DecimalField(**MONEY)
    current_difference = serializers.DecimalField(**MONEY)


class SummarySerializer(serializers.Serializer):
    as_of = serializers.DateField()
    shares_from = serializers.DateField(allow_null=True)
    owners = OwnerRowSerializer(many=True)
    year_profit = serializers.DecimalField(**MONEY, help_text="Net profit from 1 January until today.")
    available = serializers.DecimalField(**MONEY, help_text="Profit that is left to divide.")
    books = _BooksSerializer()
    waiting = serializers.IntegerField(help_text="Documents that wait for approval.")


class _StatementRowSerializer(serializers.Serializer):
    date = serializers.DateField()
    kind = serializers.ChoiceField(choices=[*Movement.Kind.values, "profit"])
    number = serializers.CharField()
    id = serializers.UUIDField()
    notes = serializers.CharField()
    amount = serializers.DecimalField(**MONEY, help_text="Below zero: the owner took it.")
    capital = serializers.DecimalField(**MONEY)
    current = serializers.DecimalField(**MONEY)


class StatementSerializer(serializers.Serializer):
    owner = OwnerSerializer()
    opening_capital = serializers.DecimalField(**MONEY)
    capital = serializers.DecimalField(**MONEY)
    current = serializers.DecimalField(**MONEY)
    rows = _StatementRowSerializer(many=True)


class _ShareSerializer(serializers.ModelSerializer):
    owner = OwnerField()
    owner_name = serializers.CharField(source="owner.name", read_only=True)
    ownership = serializers.DecimalField(**PERCENT, min_value=Decimal(0), max_value=Decimal(100))
    profit = serializers.DecimalField(**PERCENT, min_value=Decimal(0), max_value=Decimal(100))

    class Meta:
        model = Share
        fields = ["owner", "owner_name", "ownership", "profit"]


class ShareTableSerializer(serializers.ModelSerializer):
    shares = _ShareSerializer(many=True, allow_empty=False)
    is_used = serializers.SerializerMethodField(help_text="Profit was divided with it, so it stays.")

    class Meta:
        model = ShareTable
        fields = ["id", "effective_from", "notes", "is_used", "shares"]

    def get_is_used(self, table) -> bool:
        return table.distributions.exists()


class MovementSerializer(serializers.ModelSerializer):
    owner = OwnerField()
    account = AccountField()
    owner_name = serializers.CharField(source="owner.name", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None, read_only=True)
    posted_by_name = serializers.CharField(source="posted_by.full_name", default=None, read_only=True)

    class Meta:
        model = Movement
        fields = [
            "id", "number", "kind", "status", "date", "owner", "owner_name", "amount", "account", "account_name", "notes",
            "journal_entry", "created_by_name", "posted_by_name", "posted_at", "cancelled_at", "cancellation_reason",
        ]  # fmt: skip
        read_only_fields = ["number", "status", "journal_entry", "posted_at", "cancelled_at", "cancellation_reason"]

    def validate_account(self, account):
        check_money_account(self.context["request"].user.company, account)
        return account

    def create(self, validated_data):
        user = self.context["request"].user
        return Movement.objects.create(company=user.company, created_by=user, **validated_data)


class PeriodSerializer(serializers.Serializer):
    period_start = serializers.DateField()
    period_end = serializers.DateField()
    amount = serializers.DecimalField(
        **MONEY, min_value=Decimal("0.01"), required=False, help_text="Default: the whole profit that can be divided."
    )


class _LineSerializer(serializers.Serializer):
    owner = serializers.UUIDField(source="owner.id")
    owner_name = serializers.CharField(source="owner.name")
    percent = serializers.DecimalField(**PERCENT)
    amount = serializers.DecimalField(**MONEY)


class ProposalSerializer(serializers.Serializer):
    shares_from = serializers.DateField(source="shares.effective_from")
    net_profit = serializers.DecimalField(**MONEY, help_text="Of the period.")
    earlier = serializers.DecimalField(**MONEY, help_text="Divided already for a period that touches this one.")
    available = serializers.DecimalField(**MONEY, help_text="All profit until the end of the period that is left to divide.")
    amount = serializers.DecimalField(**MONEY)
    lines = _LineSerializer(many=True)


class WriteDistributionSerializer(PeriodSerializer):
    date = serializers.DateField()
    amount = serializers.DecimalField(**MONEY, min_value=Decimal("0.01"))
    notes = serializers.CharField(max_length=5000, allow_blank=True, default="")


class DistributionRowSerializer(serializers.ModelSerializer):
    class Meta:
        model = Distribution
        fields = ["id", "number", "status", "date", "period_start", "period_end", "net_profit", "amount"]


class DistributionSerializer(DistributionRowSerializer):
    shares_from = serializers.DateField(source="shares.effective_from")
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    approved_by_name = serializers.CharField(source="approved_by.full_name", default=None)
    lines = _LineSerializer(many=True)

    class Meta(DistributionRowSerializer.Meta):
        fields = [
            *DistributionRowSerializer.Meta.fields, "shares_from", "notes", "journal_entry", "created_by_name",
            "approved_by_name", "approved_at", "cancelled_at", "cancellation_reason", "lines",
        ]  # fmt: skip


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000, allow_blank=True, default="")
