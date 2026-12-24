from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, serializers
from rest_framework.permissions import IsAuthenticated

from apps.core.models.company import Company
from apps.users.api.permissions import CanEditCompany, CanViewCompany, IsCompanyMember


class CompanySerializer(serializers.ModelSerializer):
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
        ]
        read_only_fields = ["id"]


@extend_schema_view(
    get=extend_schema(summary="Retrieve the user's company", tags=["Core"]),
    patch=extend_schema(
        summary="Update the user's company",
        description="System administrators only.",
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
