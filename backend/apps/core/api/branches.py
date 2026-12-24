from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, serializers, viewsets
from rest_framework.permissions import IsAuthenticated

from apps.core.models.company import Branch
from apps.users.api.permissions import IsCompanyMember
from apps.users.roles import scope_queryset_to_user_branch


class BranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = ["id", "code", "name", "is_active"]
        read_only_fields = fields


@extend_schema_view(
    list=extend_schema(
        summary="List branches",
        description=(
            "Branches the user can work in: every branch of the company for a "
            "company-wide user, otherwise the user's own branch."
        ),
        tags=["Core"],
    ),
)
class BranchViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = BranchSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember]

    def get_queryset(self):
        user = self.request.user
        branches = Branch.objects.filter(is_deleted=False, company=user.company).order_by("code")
        return scope_queryset_to_user_branch(branches, user, "pk")
