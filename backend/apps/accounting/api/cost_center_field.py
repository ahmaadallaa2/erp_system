"""The cost center of a document or a line, for its serializer."""

from rest_framework import serializers

from apps.accounting.models import CostCenter


class CostCenterField(serializers.PrimaryKeyRelatedField):
    """A center of the company of the signed-in user. One of another company does not exist for them."""

    def get_queryset(self):
        return CostCenter.objects.filter(company=self.context["request"].user.company_id)


class CostCenterMixin(metaclass=serializers.SerializerMetaclass):
    cost_center = CostCenterField(required=False, allow_null=True, help_text="The income and expenses of the document belong to it.")
    cost_center_name = serializers.CharField(source="cost_center.name", read_only=True, default=None)

    def validate_cost_center(self, center):
        # A draft keeps a center that was closed after it was written.
        if center and not center.is_active and center.pk != getattr(self.instance, "cost_center_id", None):
            raise serializers.ValidationError("This cost center is closed.")
        return center
