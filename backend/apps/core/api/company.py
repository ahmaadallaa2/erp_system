from django.db import transaction
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated

from apps.core.models.company import Company
from apps.core.models.pricing import reprice_drafts
from apps.core.services.locks import lock
from apps.core.services.pictures import picture_url
from apps.users.api.permissions import CanEditCompany, CanViewCompany, IsCompanyMember
from apps.users.roles import has_erp_action_permission

LEGAL_FIELDS = ("name", "tax_number", "commercial_record")


class CompanySerializer(serializers.ModelSerializer):
    logo = serializers.SerializerMethodField(help_text="Address for an <img>. Set it with `PUT /api/company/logo/`.")

    class Meta:
        model = Company
        fields = [
            "id",
            "name",
            "tax_number",
            "commercial_record",
            "email",
            "phone",
            "website",
            "address",
            "enforce_credit_limit",
            "post_stock_entries",
            "lock_prices",
            "expiry_notice_days",
            "vat_registered",
            "vat_rate",
            "currency",
            "logo",
        ]
        read_only_fields = ["id", "currency"]

    def get_logo(self, company) -> str | None:
        return picture_url(company.logo)


@extend_schema_view(
    get=extend_schema(summary="Retrieve the user's company", tags=["Core"]),
    patch=extend_schema(
        summary="Update the user's company",
        description=(
            "A company admin changes the contact details (email, phone, website, address) and the rules of the company. "
            "Name, tax number and commercial record are changed by system administrators only."
        ),
        tags=["Core"],
    ),
)
class CompanyAPIView(generics.RetrieveUpdateAPIView):
    """The signed-in user's own company; there is no way to name another one."""

    serializer_class = CompanySerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "head", "options"]

    def get_permissions(self):
        allowed = CanEditCompany if self.request.method == "PATCH" else CanViewCompany
        return [IsAuthenticated(), IsCompanyMember(), allowed()]

    def get_object(self):
        return self.request.user.company

    def perform_update(self, serializer):
        with transaction.atomic():
            # Read again: closing the books writes on the same record.
            lock(serializer.instance)
            # A form may send every field back; only a real change is refused.
            changed = [
                field
                for field in LEGAL_FIELDS
                if field in serializer.validated_data
                and (serializer.validated_data[field] or None) != (getattr(serializer.instance, field) or None)
            ]
            if changed and not has_erp_action_permission(self.request.user, "core.company.edit_legal"):
                raise PermissionDenied(f"Only a system administrator can change: {', '.join(changed)}.")
            before = (serializer.instance.vat_registered, serializer.instance.vat_rate)
            company = serializer.save()
            if before != (company.vat_registered, company.vat_rate):
                reprice_drafts(company)
