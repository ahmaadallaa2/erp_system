from rest_framework import serializers

from apps.core.models.company import Branch
from apps.partners.models import Partner
from apps.sales.api.rep_field import SalesRepField
from apps.sales.models import SalesRep, SalesTarget
from apps.users.models import User
from apps.users.roles import user_can_access_branch_id

MONEY = {"max_digits": 20, "decimal_places": 2}
PERCENT = {"max_digits": 12, "decimal_places": 1, "allow_null": True}


class _OfCompany(serializers.PrimaryKeyRelatedField):
    """A record of the company of the signed-in user. One of another company does not exist for them."""

    def __init__(self, model=None, **options):
        self.model = model
        super().__init__(**options)

    def get_queryset(self):
        return self.model.objects.filter(company=self.context["request"].user.company_id)


class SalesRepSerializer(serializers.ModelSerializer):
    user = _OfCompany(User, required=False, allow_null=True, help_text="The account of the rep, if there is one.")
    branch = _OfCompany(Branch, required=False, allow_null=True, help_text="`null`: sells for every branch.")
    user_name = serializers.CharField(source="user.full_name", read_only=True, default=None)
    branch_name = serializers.CharField(source="branch.name", read_only=True, default=None)
    customer_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = SalesRep
        fields = ["id", "name", "phone", "user", "user_name", "branch", "branch_name", "is_active", "customer_count"]
        validators = []

    def validate_branch(self, branch):
        user = self.context["request"].user
        if branch and not user_can_access_branch_id(user, branch.pk):
            raise serializers.ValidationError("Selected branch is outside the user's branch access.")
        return branch

    def validate(self, attrs):
        user = self.context["request"].user
        if not user_can_access_branch_id(user, attrs.get("branch") and attrs["branch"].pk):
            raise serializers.ValidationError({"branch": "Selected branch is outside the user's branch access."})
        others = SalesRep.objects.filter(company=user.company_id)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if "name" in attrs and others.filter(name=attrs["name"]).exists():
            raise serializers.ValidationError({"name": "A sales rep with this name already exists."})
        if attrs.get("user") and others.filter(user=attrs["user"]).exists():
            raise serializers.ValidationError({"user": "This user is already a sales rep."})
        return attrs


class SalesTargetSerializer(serializers.ModelSerializer):
    sales_rep = SalesRepField(required=False, allow_null=True)
    customer = _OfCompany(Partner, required=False, allow_null=True)
    sales_rep_name = serializers.CharField(source="sales_rep.name", read_only=True, default=None)
    customer_name = serializers.CharField(source="customer.name", read_only=True, default=None)
    achieved_amount = serializers.DecimalField(**MONEY, read_only=True)
    achieved_count = serializers.IntegerField(read_only=True)
    amount_percent = serializers.DecimalField(**PERCENT, read_only=True)
    count_percent = serializers.DecimalField(**PERCENT, read_only=True)

    class Meta:
        model = SalesTarget
        fields = [
            "id", "month", "sales_rep", "sales_rep_name", "customer", "customer_name", "amount", "invoice_count",
            "achieved_amount", "achieved_count", "amount_percent", "count_percent",
        ]  # fmt: skip
        validators = []

    def validate_month(self, month):
        return month.replace(day=1)

    def validate(self, attrs):
        def value(name):
            return attrs[name] if name in attrs else getattr(self.instance, name, None)

        rep, customer, month = value("sales_rep"), value("customer"), value("month")
        if (rep is None) == (customer is None):
            raise serializers.ValidationError({"sales_rep": "Choose a sales rep or a customer, one of them."})
        if customer and customer.partner_type not in ("customer", "both"):
            raise serializers.ValidationError({"customer": "Selected partner is not a customer."})
        if rep and not user_can_access_branch_id(self.context["request"].user, rep.branch_id):
            raise serializers.ValidationError({"sales_rep": "This sales rep belongs to another branch."})
        if not value("amount") and not value("invoice_count"):
            raise serializers.ValidationError({"amount": "Enter a value or a number of invoices."})
        same = SalesTarget.objects.filter(sales_rep=rep, customer=customer, month=month)
        if same.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"month": "There is a target for this month already."})
        return attrs


class CollectionSerializer(serializers.Serializer):
    id = serializers.UUIDField(allow_null=True)
    name = serializers.CharField(allow_blank=True)
    receipt_count = serializers.IntegerField()
    received = serializers.DecimalField(**MONEY)
    refunded = serializers.DecimalField(**MONEY)
    net = serializers.DecimalField(**MONEY)
