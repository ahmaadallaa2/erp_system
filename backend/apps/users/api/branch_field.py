from rest_framework import serializers

from apps.core.models.company import Branch
from apps.users.roles import user_can_access_branch_id


class DocumentBranchMixin(metaclass=serializers.SerializerMetaclass):
    """`branch` of a document: chosen when it is created, fixed afterwards.

    Without a choice the document goes to the user's own branch. A user who has
    none (a company admin, usually) must choose. The number of the document
    belongs to the sequence of its branch, so the branch cannot change later.
    """

    branch = serializers.PrimaryKeyRelatedField(
        queryset=Branch.objects.filter(is_active=True),
        required=False,
        help_text="Optional on create; the default is the user's branch. Cannot be changed later.",
    )

    def validate_branch(self, value):
        user = self.context["request"].user

        if value.company_id != user.company_id:
            raise serializers.ValidationError("Selected branch does not belong to the user's company.")

        if not user_can_access_branch_id(user, value.id):
            raise serializers.ValidationError("Selected branch is outside the user's branch access.")

        if self.instance is not None and value.id != self.instance.branch_id:
            raise serializers.ValidationError("The branch cannot be changed after the document is created.")

        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)

        if self.instance is None and "branch" not in attrs:
            user = self.context["request"].user
            if not user.branch:
                raise serializers.ValidationError({"branch": "Select a branch: the user is not assigned to one."})
            attrs["branch"] = user.branch

        warehouse = attrs.get("warehouse")
        branch = attrs.get("branch") or getattr(self.instance, "branch", None)
        if warehouse is not None and branch is not None and warehouse.branch_id != branch.id:
            raise serializers.ValidationError({"warehouse": "Selected warehouse belongs to another branch."})

        return attrs
