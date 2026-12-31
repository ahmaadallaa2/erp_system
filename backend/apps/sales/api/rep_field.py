"""The sales rep of a document, for its serializer."""

from rest_framework import serializers

from apps.sales.models import SalesRep


class SalesRepField(serializers.PrimaryKeyRelatedField):
    """A rep of the company of the signed-in user. A rep of another company does not exist for them."""

    def get_queryset(self):
        return SalesRep.objects.filter(company=self.context["request"].user.company_id)


class SalesRepMixin(metaclass=serializers.SerializerMetaclass):
    """
    `sales_rep` of a document of a customer. A new document that does not send one takes the rep of its customer;
    sending `null` says that it has none.
    """

    sales_rep = SalesRepField(required=False, allow_null=True, help_text="Default: the rep of the customer.")
    sales_rep_name = serializers.CharField(source="sales_rep.name", read_only=True, default=None)
    rep_customer_field = "customer"

    def rep_customer(self, attrs):
        """The customer of the document, or None when it is not about a customer."""
        name = self.rep_customer_field
        return attrs.get(name) or getattr(self.instance, name, None)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        customer = self.rep_customer(attrs)
        branch = attrs.get("branch") or getattr(self.instance, "branch", None)
        rep = attrs.get("sales_rep")
        if customer is None:
            if rep:
                raise serializers.ValidationError({"sales_rep": "Only a document of a customer has a sales rep."})
            if self.instance is not None and self.instance.sales_rep_id:
                attrs["sales_rep"] = None
            return attrs
        if self.instance is None and "sales_rep" not in attrs:
            usual = customer.sales_rep
            attrs["sales_rep"] = usual if usual and usual.is_active and usual.sells_for(branch.pk) else None
        elif rep and rep.pk != getattr(self.instance, "sales_rep_id", None):
            if not rep.is_active:
                raise serializers.ValidationError({"sales_rep": "This sales rep is closed."})
            if not rep.sells_for(branch.pk):
                raise serializers.ValidationError({"sales_rep": "This sales rep belongs to another branch."})
        return attrs
