from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from django.db import transaction
from rest_framework import serializers

from apps.accounting.api.cost_center_field import CostCenterMixin
from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.journal import Journal
from apps.accounting.models.account import Account
from apps.accounting.models.payment import Payment
from apps.accounting.models.payment_allocation import PaymentAllocation
from apps.accounting.services import cost_centers
from apps.accounting.services.payment_allocation_service import (
    INVOICE_TYPES,
    PaymentAllocationService,
)
from apps.accounting.services.chart_of_accounts_seed import STANDARD_CHART_OF_ACCOUNTS
from apps.core.models.company import Company
from apps.sales.api.rep_field import SalesRepMixin
from apps.users.api.branch_field import DocumentBranchMixin


STANDARD_CODES = {row["code"] for row in STANDARD_CHART_OF_ACCOUNTS}


class AccountLookupSerializer(serializers.ModelSerializer):
    is_system = serializers.SerializerMethodField(help_text="A feature posts to it by itself.")

    class Meta:
        model = Account
        fields = [
            "id",
            "code",
            "name",
            "account_type",
            "normal_balance",
            "is_postable",
            "is_active",
            "is_system",
            "requires_cost_center",
        ]
        read_only_fields = fields

    def get_is_system(self, account) -> bool:
        return bool(account.system_role)


class AccountTreeSerializer(AccountLookupSerializer):
    class Meta(AccountLookupSerializer.Meta):
        fields = [*AccountLookupSerializer.Meta.fields, "parent"]
        read_only_fields = fields


class AccountEditSerializer(serializers.ModelSerializer):
    """A new account under a group, or a new name for one. Its type and its side are those of the group."""

    class Meta:
        model = Account
        fields = ["id", "code", "name", "parent", "is_active", "requires_cost_center"]

    def validate_requires_cost_center(self, value):
        if value and not cost_centers.has_open(self.context["request"].user.company):
            raise serializers.ValidationError("Add a cost center first.")
        return value

    def save(self, **kwargs):
        if not self.validated_data.get("requires_cost_center"):
            return super().save(**kwargs)
        # Somebody may be closing the last open center at this moment.
        with transaction.atomic():
            Company.objects.select_for_update(no_key=True).get(pk=self.context["request"].user.company_id)
            self.validate_requires_cost_center(True)
            return super().save(**kwargs)

    def validate_parent(self, value):
        if value is None or value.company_id != self.context["request"].user.company_id or value.is_postable:
            raise serializers.ValidationError("Choose a group account of the company.")
        return value

    def validate_code(self, value):
        user = self.context["request"].user
        same = Account.objects.filter(company=user.company, code=value, is_deleted=False)
        if self.instance:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError("An account with this code already exists.")
        return value

    def validate(self, attrs):
        if self.instance is None and attrs.get("parent") is None:
            raise serializers.ValidationError({"parent": "Choose a group account of the company."})
        # The services post to the accounts of the standard chart by their code.
        if self.instance and self.instance.code in STANDARD_CODES:
            for field in ("code", "parent", "is_active"):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: "Only the name of a standard account can be changed."})
        if self.instance and self.instance.system_role and attrs.get("is_active") is False:
            raise serializers.ValidationError({"is_active": "Documents post to this account, so it stays active."})
        if self.instance and "parent" in attrs and attrs["parent"].account_type != self.instance.account_type:
            raise serializers.ValidationError({"parent": "The group must be of the same type."})
        return attrs

    def create(self, validated_data):
        group = validated_data["parent"]
        return Account.objects.create(
            company=group.company,
            account_type=group.account_type,
            normal_balance=group.normal_balance,
            is_postable=True,
            **validated_data,
        )


class JournalBasicSerializer(serializers.ModelSerializer):
    class Meta:
        model = Journal
        fields = [
            "id",
            "code",
            "name",
            "type",
        ]
        read_only_fields = fields


class JournalItemLineSerializer(serializers.ModelSerializer):
    account_id = serializers.UUIDField(source="account.id", read_only=True)
    account_code = serializers.CharField(source="account.code", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)
    partner_id = serializers.UUIDField(source="partner.id", read_only=True)
    partner_name = serializers.CharField(source="partner.name", read_only=True)
    cost_center_name = serializers.CharField(source="cost_center.name", read_only=True, default=None)

    class Meta:
        model = JournalItem
        fields = [
            "id",
            "account_id",
            "account_code",
            "account_name",
            "partner_id",
            "partner_name",
            "cost_center",
            "cost_center_name",
            "debit",
            "credit",
            "description",
        ]
        read_only_fields = fields


class JournalEntryListSerializer(serializers.ModelSerializer):
    description = serializers.CharField(source="notes", read_only=True)
    journal = JournalBasicSerializer(read_only=True)
    # Debit and credit are equal on a posted entry; annotated by the view.
    total_debit = serializers.DecimalField(source="debit_sum", max_digits=20, decimal_places=2, read_only=True)
    total_credit = serializers.DecimalField(source="credit_sum", max_digits=20, decimal_places=2, read_only=True)

    class Meta:
        model = JournalEntry
        fields = [
            "id",
            "entry_number",
            "date",
            "status",
            "reference",
            "description",
            "branch",
            "journal",
            "total_debit",
            "total_credit",
        ]
        read_only_fields = fields


class JournalEntryFilterSerializer(serializers.Serializer):
    """Query parameters of the journal entry list."""

    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
    status = serializers.ChoiceField(choices=JournalEntry.STATUS_CHOICES, required=False)
    journal_type = serializers.ChoiceField(choices=Journal.JOURNAL_TYPES, required=False)
    branch = serializers.UUIDField(required=False)
    search = serializers.CharField(required=False, help_text="Part of the entry number or the reference.")


class JournalEntrySourceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["sales_invoice", "purchase_invoice", "payment", "expense", "stock_transaction", "invoice_return"])
    id = serializers.UUIDField()


class JournalEntryDetailSerializer(serializers.ModelSerializer):
    description = serializers.CharField(source="notes", read_only=True)
    journal = JournalBasicSerializer(read_only=True)
    total_debit = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    total_credit = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )
    items = JournalItemLineSerializer(many=True, read_only=True)
    source = serializers.SerializerMethodField(help_text="The document that created the entry, or null.")
    reversed_by = serializers.SerializerMethodField()

    class Meta:
        model = JournalEntry
        fields = [
            "id",
            "entry_number",
            "date",
            "status",
            "reference",
            "description",
            "branch",
            "journal",
            "total_debit",
            "total_credit",
            "items",
            "source",
            "is_manual",
            "reversal_of",
            "reversed_by",
        ]
        read_only_fields = fields

    @extend_schema_field(serializers.UUIDField(allow_null=True))
    def get_reversed_by(self, entry):
        reversal = getattr(entry, "reversed_by", None)
        return reversal and str(reversal.pk)

    @extend_schema_field(JournalEntrySourceSerializer(allow_null=True))
    def get_source(self, entry):
        # Numbers repeat across branches, so the reference alone does not name one document.
        for kind in ("sales_invoice", "purchase_invoice", "linked_payment", "expense", "stock_transaction", "invoice_return"):
            document = getattr(entry, kind, None)
            if document is not None:
                return {"type": kind.removeprefix("linked_"), "id": str(document.pk)}
        return None


class PaymentSerializer(SalesRepMixin, CostCenterMixin, DocumentBranchMixin, serializers.ModelSerializer):
    rep_customer_field = "partner"
    journal_entry_id = serializers.UUIDField(read_only=True)
    partner_name = serializers.CharField(source="partner.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)
    allocated_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    unallocated_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "company",
            "branch",
            "branch_name",
            "voucher_number",
            "partner",
            "partner_name",
            "sales_rep",
            "sales_rep_name",
            "cost_center",
            "cost_center_name",
            "payment_type",
            "is_refund",
            "payment_method",
            "account",
            "account_name",
            "amount",
            "allocated_amount",
            "unallocated_amount",
            "date",
            "status",
            "reference",
            "notes",
            "journal_entry",
            "journal_entry_id",
            "posted_by",
            "posted_at",
            "cancelled_by",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "voucher_number",
            "status",
            "journal_entry",
            "journal_entry_id",
            "posted_by",
            "posted_at",
            "cancelled_by",
            "cancelled_at",
            "cancellation_reason",
            "company",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        request = self.context.get("request")
        user = getattr(request, "user", None)

        if not user or not user.is_authenticated:
            raise serializers.ValidationError("Authentication is required.")

        if not user.company:
            raise serializers.ValidationError(
                "Authenticated user is not assigned to a company."
            )

        return super().validate(attrs)

    def rep_customer(self, attrs):
        """Only the money of a customer has a rep: a receipt, or a refund that takes one back."""

        def value(name, default=None):
            return attrs[name] if name in attrs else getattr(self.instance, name, default)

        from_customer = (value("payment_type") == "inbound") != bool(value("is_refund", False))
        return super().rep_customer(attrs) if from_customer else None

    def validate_partner(self, value):
        request = self.context["request"]
        user = request.user

        if value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected partner does not belong to the user's company."
            )

        return value

    def validate_account(self, value):
        request = self.context["request"]
        user = request.user

        if value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected account does not belong to the user's company."
            )

        return value

    def create(self, validated_data):
        request = self.context["request"]
        user = request.user

        validated_data["company"] = user.company

        return super().create(validated_data)


class PaymentAllocationRequestSerializer(serializers.Serializer):
    invoice_id = serializers.UUIDField()
    invoice_type = serializers.ChoiceField(choices=list(INVOICE_TYPES))
    amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )


class PaymentAllocationSerializer(serializers.ModelSerializer):
    invoice_type = serializers.SerializerMethodField()
    invoice_id = serializers.UUIDField(source="invoice_object_id", read_only=True)
    invoice_number = serializers.CharField(source="invoice.invoice_number", read_only=True)
    invoice_amount_paid = serializers.DecimalField(
        source="invoice.amount_paid", max_digits=12, decimal_places=2, read_only=True
    )
    invoice_amount_due = serializers.DecimalField(
        source="invoice.amount_due", max_digits=12, decimal_places=2, read_only=True
    )
    invoice_payment_status = serializers.CharField(source="invoice.payment_status", read_only=True)
    payment_unallocated_amount = serializers.DecimalField(
        source="payment.unallocated_amount", max_digits=12, decimal_places=2, read_only=True
    )

    class Meta:
        model = PaymentAllocation
        fields = [
            "id",
            "payment",
            "invoice_type",
            "invoice_id",
            "invoice_number",
            "amount",
            "invoice_amount_paid",
            "invoice_amount_due",
            "invoice_payment_status",
            "payment_unallocated_amount",
            "created_at",
        ]
        read_only_fields = fields

    def get_invoice_type(self, obj) -> str:
        return PaymentAllocationService.invoice_type_for(obj)
