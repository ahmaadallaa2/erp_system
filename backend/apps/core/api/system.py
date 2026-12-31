"""System administration: companies, their currency and first admin, financial years and numbering. For system admins only (ADR-0019)."""

from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounting.models import JournalEntry
from apps.core.api.docs import docs_link
from apps.core.models import Branch, Company, FiscalYear
from apps.core.services import system
from apps.core.services.locks import lock
from apps.users.api.permissions import HasERPActionPermission
from apps.users.api.serializers import UserAdminSerializer
from apps.zatca.models import ZatcaUnit


class CanManageSystem(HasERPActionPermission):
    action = "core.system.manage"
    message = "Only system administrators can do this."


class _SystemView:
    permission_classes = [IsAuthenticated, CanManageSystem]


class CompanyRowSerializer(serializers.ModelSerializer):
    branches = serializers.IntegerField(source="branch_count", read_only=True)
    users = serializers.IntegerField(source="user_count", read_only=True, help_text="Active users.")
    currency = serializers.ChoiceField(
        choices=system.CURRENCIES, required=False, help_text="The name of every amount. Nothing is converted."
    )
    currency_fixed = serializers.BooleanField(
        read_only=True, help_text="Something is posted, or the company is linked to ZATCA: the currency stays."
    )

    class Meta:
        model = Company
        fields = [
            "id", "name", "tax_number", "commercial_record", "email", "phone", "website", "address", "currency",
            "currency_fixed", "branches", "users", "created_at",
        ]  # fmt: skip
        read_only_fields = ["id", "created_at"]

    def validate_name(self, value):
        same = Company.objects.filter(is_deleted=False, name__iexact=value)
        if self.instance is not None:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError("A company with this name already exists.")
        return value

    def validate_currency(self, value):
        """Another name beside old amounts would change what they say."""
        if self.instance is not None and value != self.instance.currency and self.instance.currency_fixed:
            raise serializers.ValidationError("The currency cannot change after the first posted document.")
        return value


class NewCompanySerializer(CompanyRowSerializer):
    """A company that people can use at once: with its first branch and the person who runs it."""

    branch_name = serializers.CharField(write_only=True, max_length=255)
    admin_name = serializers.CharField(write_only=True, max_length=255)
    admin_email = serializers.EmailField(write_only=True)
    admin_password = serializers.CharField(write_only=True, trim_whitespace=False, style={"input_type": "password"})

    class Meta(CompanyRowSerializer.Meta):
        fields = [*CompanyRowSerializer.Meta.fields, "branch_name", "admin_name", "admin_email", "admin_password"]

    ADMIN = {"full_name": "admin_name", "email": "admin_email", "password": "admin_password"}

    @transaction.atomic
    def create(self, validated_data):
        admin = {field: validated_data.pop(name) for field, name in self.ADMIN.items()}
        branch_name = validated_data.pop("branch_name")
        currency = validated_data.setdefault("currency", "SAR")
        company = Company.objects.create(vat_rate=system.VAT_RATES.get(currency, 0), **validated_data)
        Branch.objects.create(company=company, name=branch_name)
        user = UserAdminSerializer(
            data={**admin, "user_type": "company_admin", "company": company.pk}, context=self.context
        )
        if not user.is_valid():
            raise serializers.ValidationError({self.ADMIN.get(name, name): why for name, why in user.errors.items()})
        user.save()
        return _companies().get(pk=company.pk)


def _companies():
    return (
        Company.objects.filter(is_deleted=False)
        .annotate(
            branch_count=Count("branches", filter=Q(branches__is_deleted=False), distinct=True),
            user_count=Count("users", filter=Q(users__is_active=True), distinct=True),
            currency_fixed=Exists(JournalEntry.objects.filter(company=OuterRef("pk")).exclude(status="draft"))
            | Exists(ZatcaUnit.objects.filter(company=OuterRef("pk"), linked_at__isnull=False)),
        )
        .order_by("name")
    )


def _company(pk):
    return get_object_or_404(Company, pk=pk, is_deleted=False)


@extend_schema_view(
    get=extend_schema(summary="List every company", tags=["System"], responses=CompanyRowSerializer(many=True)),
    post=extend_schema(
        summary="Add a company",
        description="Creates the company, its chart of accounts, its first branch and its first company admin, or nothing.",
        tags=["System"],
    ),
)
class CompanyListView(_SystemView, generics.ListCreateAPIView):
    def get_queryset(self):
        return _companies()

    def get_serializer_class(self):
        return NewCompanySerializer if self.request.method == "POST" else CompanyRowSerializer


@extend_schema_view(
    get=extend_schema(summary="Retrieve a company", tags=["System"]),
    patch=extend_schema(
        summary="Update a company",
        description="Its legal details too. There is no delete: documents and entries belong to a company.",
        tags=["System"],
    ),
)
class CompanyDetailView(_SystemView, generics.RetrieveUpdateAPIView):
    serializer_class = CompanyRowSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        return _companies()

    @transaction.atomic
    def perform_update(self, serializer):
        # Read again: the company itself may be closing its books on the same record.
        lock(serializer.instance)
        serializer.save()


class FiscalYearSerializer(serializers.ModelSerializer):
    class Meta:
        model = FiscalYear
        fields = ["id", "name", "start_date", "end_date", "is_closed"]
        read_only_fields = ["id"]

    def validate(self, attrs):
        """`company` is in the context, or it is the one of the year that changes."""
        company = self.instance.company_id if self.instance else self.context["company"].pk
        first, last, name = (
            attrs.get(field, getattr(self.instance, field, None)) for field in ("start_date", "end_date", "name")
        )
        if first > last:
            raise serializers.ValidationError({"end_date": "The last day must not be before the first day."})
        others = FiscalYear.objects.filter(company=company, is_deleted=False)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if others.filter(name=name).exists():
            raise serializers.ValidationError({"name": "A financial year with this name already exists."})
        moved = self.instance is None or (first, last) != (self.instance.start_date, self.instance.end_date)
        if moved and others.filter(start_date__lte=last, end_date__gte=first).exists():
            raise serializers.ValidationError({"start_date": "Another financial year has some of these days."})
        return attrs


@extend_schema_view(
    get=extend_schema(summary="Financial years of a company", tags=["System"]),
    post=extend_schema(summary="Add a financial year", tags=["System"]),
)
class FiscalYearListView(_SystemView, generics.ListCreateAPIView):
    serializer_class = FiscalYearSerializer
    queryset = FiscalYear.objects.none()

    def get_queryset(self):
        return FiscalYear.objects.filter(company=_company(self.kwargs["pk"]), is_deleted=False).order_by("-start_date")

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if "pk" in self.kwargs:
            context["company"] = _company(self.kwargs["pk"])
        return context

    def perform_create(self, serializer):
        serializer.save(company=serializer.context["company"])


@extend_schema_view(
    patch=extend_schema(
        summary="Update a financial year",
        description="Nothing is posted on a day of a closed year. A company closes its months itself: `/api/accounting/closing/`.",
        tags=["System"],
    ),
)
class FiscalYearDetailView(_SystemView, generics.UpdateAPIView):
    serializer_class = FiscalYearSerializer
    queryset = FiscalYear.objects.filter(is_deleted=False, company__is_deleted=False)
    http_method_names = ["patch", "options"]


class NumberSerializer(serializers.Serializer):
    branch = serializers.UUIDField()
    branch_name = serializers.CharField(read_only=True)
    kind = serializers.ChoiceField(choices=list(system.NUMBERED))
    next = serializers.IntegerField(min_value=1, max_value=system.HIGHEST)
    text = serializers.CharField(read_only=True, help_text="The number as it stands on the document.")


class NumberingView(_SystemView, APIView):
    @extend_schema(
        summary="The next number of each document", tags=["System"], responses=NumberSerializer(many=True)
    )
    def get(self, request, pk):
        return Response(NumberSerializer(system.numbers_of(_company(pk)), many=True).data)

    @extend_schema(
        summary="Go on from a higher number",
        description="For a company that comes from another system. A lower number is refused: it may be taken.",
        tags=["System"],
        request=NumberSerializer,
        responses=NumberSerializer(many=True),
    )
    def put(self, request, pk):
        company = _company(pk)
        body = NumberSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        asked = body.validated_data
        branch = get_object_or_404(Branch, pk=asked["branch"], company=company, is_deleted=False)
        try:
            system.set_next_number(branch, asked["kind"], asked["next"])
        except ValueError as exc:
            raise serializers.ValidationError({"next": str(exc)}) from exc
        return self.get(request, pk)


class DocsLinkSerializer(serializers.Serializer):
    path = serializers.CharField(allow_null=True, help_text="Null: this server has no API reference.")


class DocsLinkView(_SystemView, APIView):
    @extend_schema(
        summary="A link to the API reference", description="Works for an hour.", tags=["System"], request=None,
        responses=DocsLinkSerializer,
    )  # fmt: skip
    def post(self, request):
        return Response({"path": docs_link()}, status=status.HTTP_200_OK)
