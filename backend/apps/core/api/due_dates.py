from datetime import timedelta

from drf_spectacular.utils import OpenApiParameter
from rest_framework import serializers

from apps.core.services.dashboard import dashboard_today
from apps.core.services.due_dates import is_overdue

OVERDUE_PARAMETER = OpenApiParameter(
    "overdue", bool, description="`true`: posted invoices past their due date that still have an amount due."
)


class DueDateMixin(serializers.Serializer):
    """
    `due_date` of an invoice serializer. A new invoice that does not send one takes it from the payment days of its
    customer or supplier; sending `null` says that it has none.
    """

    is_overdue = serializers.SerializerMethodField()
    date_field = "date"
    party_field = "customer"

    def get_is_overdue(self, invoice) -> bool:
        return is_overdue(invoice)

    def validate(self, attrs):
        attrs = super().validate(attrs)

        def value(name):
            return attrs[name] if name in attrs else getattr(self.instance, name, None)

        date = value(self.date_field) or dashboard_today()
        if self.instance is None and "due_date" not in attrs:
            days = attrs[self.party_field].payment_days
            if days is not None:
                attrs["due_date"] = date + timedelta(days=days)
        due = value("due_date")
        if due and due < date:
            raise serializers.ValidationError({"due_date": "The due date is before the date of the invoice."})
        return attrs
