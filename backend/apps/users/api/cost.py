"""What goods cost leaves the API only for whoever may see it (`inventory.cost.view`)."""

from apps.users.roles import has_erp_action_permission

SEE_COST = "inventory.cost.view"


def sees_cost(context) -> bool:
    """Asked once for a whole list: the answer is kept in the context of the serializer."""
    if "sees_cost" not in context:
        request = context.get("request")
        context["sees_cost"] = bool(request) and has_erp_action_permission(request.user, SEE_COST)
    return context["sees_cost"]


class CostFieldsMixin:
    """The fields in `cost_fields` are null for a user who may not see cost."""

    cost_fields = ()

    def may_see_cost(self) -> bool:
        return sees_cost(self.context)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not sees_cost(self.context):
            data.update(dict.fromkeys(self.cost_fields))
        return data
