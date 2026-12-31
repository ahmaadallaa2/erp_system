from decimal import Decimal

from rest_framework import serializers

from apps.accounting.api.cost_center_field import CostCenterField
from apps.accounting.models import Account
from apps.accounting.services.entries import Line
from apps.core.models.company import Branch
from apps.partners.models import Partner
from apps.users.roles import has_company_wide_access, user_can_access_branch_id

MONEY = {"max_digits": 12, "decimal_places": 2, "min_value": Decimal("0"), "default": Decimal("0")}


class EntryLineSerializer(serializers.Serializer):
    account = serializers.PrimaryKeyRelatedField(queryset=Account.objects.none())
    partner = serializers.PrimaryKeyRelatedField(queryset=Partner.objects.none(), allow_null=True, default=None)
    description = serializers.CharField(max_length=255, allow_blank=True, default="")
    cost_center = CostCenterField(allow_null=True, default=None)
    debit = serializers.DecimalField(**MONEY)
    credit = serializers.DecimalField(**MONEY)

    def get_fields(self):
        fields = super().get_fields()
        company = self.context["request"].user.company
        fields["account"].queryset = Account.objects.filter(
            company=company, is_deleted=False, is_active=True, is_postable=True
        )
        fields["partner"].queryset = Partner.objects.filter(company=company, is_deleted=False)
        return fields

    def validate(self, attrs):
        if (attrs["debit"] > 0) == (attrs["credit"] > 0):
            raise serializers.ValidationError("Write a debit or a credit on each line.")
        takes_partner = attrs["account"].allow_reconciliation
        if takes_partner and not attrs["partner"]:
            raise serializers.ValidationError({"partner": "This account needs a customer or a supplier."})
        if not takes_partner:
            attrs["partner"] = None
        return attrs


class ManualEntrySerializer(serializers.Serializer):
    """A manual entry, written whole each time. It may stay unbalanced until it is posted."""

    date = serializers.DateField()
    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        allow_null=True,
        default=None,
        help_text="`null`: the whole company; only for a user who sees every branch.",
    )
    reference = serializers.CharField(max_length=100, allow_blank=True, default="")
    description = serializers.CharField(max_length=2000)
    items = EntryLineSerializer(many=True)

    def validate(self, attrs):
        user, branch = self.context["request"].user, attrs["branch"]
        if branch is None:
            if not has_company_wide_access(user):
                attrs["branch"] = user.branch
        elif branch.company_id != user.company_id or not user_can_access_branch_id(user, branch.id):
            raise serializers.ValidationError({"branch": "Selected branch is outside the user's branch access."})
        if len(attrs["items"]) < 2:
            raise serializers.ValidationError({"items": "An entry has at least two lines."})
        return attrs

    def for_service(self):
        data = dict(self.validated_data)
        about = data["description"]
        return {
            "date": data["date"],
            "branch": data["branch"],
            "reference": data["reference"],
            "notes": about,
            "lines": [
                Line(i["account"], i["debit"] - i["credit"], i["description"] or about, i["partner"], i["cost_center"])
                for i in data["items"]
            ],
        }


class ReverseSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=1000)
