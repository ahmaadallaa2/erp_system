"""The price level of a customer, for the serializers of other apps."""

from rest_framework import serializers

from apps.sales.models import PriceLevel


class PriceLevelField(serializers.PrimaryKeyRelatedField):
    """A level of the company of the signed-in user. One of another company does not exist for them."""

    def get_queryset(self):
        return PriceLevel.objects.filter(company=self.context["request"].user.company_id)
