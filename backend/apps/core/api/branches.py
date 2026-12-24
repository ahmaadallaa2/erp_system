from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, serializers, viewsets
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated

from apps.core.models.company import Branch
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember
from apps.users.roles import scope_queryset_to_user_branch


class BranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = ["id", "code", "name", "address", "phone", "is_active"]
        # Generated, like the code of a warehouse.
        read_only_fields = ["id", "code"]


@extend_schema_view(
    list=extend_schema(
        summary="List branches",
        description=(
            "Branches the user can work in: every branch of the company for a "
            "company-wide user, otherwise the user's own branch."
        ),
        tags=["Core"],
    ),
    retrieve=extend_schema(summary="Retrieve branch", tags=["Core"]),
    create=extend_schema(summary="Create branch", tags=["Core"]),
    update=extend_schema(summary="Update branch", tags=["Core"]),
    partial_update=extend_schema(
        summary="Partially update branch",
        description="Send `is_active: false` to close a branch: no new document can use it.",
        tags=["Core"],
    ),
)
class BranchViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """No delete: a branch owns documents, warehouses and users. It is closed instead."""

    serializer_class = BranchSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "core.branch"

    def get_permissions(self):
        # Every company user reads the branches of their scope, also one without a role.
        if self.request.method in SAFE_METHODS:
            return [IsAuthenticated(), IsCompanyMember()]
        return [IsAuthenticated(), IsCompanyMember(), HasERPResourcePermission()]

    def get_queryset(self):
        user = self.request.user
        branches = Branch.objects.filter(is_deleted=False, company=user.company).order_by("code")
        return scope_queryset_to_user_branch(branches, user, "pk")

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)
