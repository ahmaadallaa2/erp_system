from django.db import transaction
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Company
from apps.core.services.dashboard import dashboard_today
from apps.core.services.locks import lock_by_id
from apps.core.services.periods import drafts_until
from apps.users.api.permissions import CanViewAccountingReports, HasERPActionPermission, IsCompanyMember
from apps.users.roles import has_erp_action_permission


class CanClosePeriod(HasERPActionPermission):
    action = "accounting.period.close"


class _DraftsSerializer(serializers.Serializer):
    sales = serializers.IntegerField()
    purchases = serializers.IntegerField()
    payments = serializers.IntegerField()
    expenses = serializers.IntegerField()
    stock_transactions = serializers.IntegerField()
    journal_entries = serializers.IntegerField()
    owners = serializers.IntegerField(help_text="Owners' movements and profit distributions that wait for approval.")
    payroll = serializers.IntegerField(help_text="Payrolls of the months in the period that are not approved.")


class ClosingSerializer(serializers.Serializer):
    closed_until = serializers.DateField(allow_null=True)
    drafts = _DraftsSerializer(allow_null=True, help_text="Drafts up to `until`, when it was asked.")


class CloseSerializer(serializers.Serializer):
    closed_until = serializers.DateField(allow_null=True)


class ClosingAPIView(APIView):
    """The day up to which the books of the company are closed."""

    def get_permissions(self):
        allowed = CanClosePeriod if self.request.method == "POST" else CanViewAccountingReports
        return [IsAuthenticated(), IsCompanyMember(), allowed()]

    @extend_schema(
        summary="The closed period",
        tags=["Accounting"],
        parameters=[OpenApiParameter("until", str, description="YYYY-MM-DD: also count the drafts up to this day.")],
        responses=ClosingSerializer,
    )
    def get(self, request):
        until = request.query_params.get("until")
        day = serializers.DateField().run_validation(until) if until else None
        return self._reply(request.user.company, day)

    @extend_schema(
        summary="Close the books up to a day",
        description="A company admin can also move the day back, or open everything with null.",
        tags=["Accounting"],
        request=CloseSerializer,
        responses=ClosingSerializer,
    )
    def post(self, request):
        serializer = CloseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        day = serializer.validated_data["closed_until"]
        if day and day > dashboard_today():
            raise ValidationError({"closed_until": ["A day in the future cannot be closed."]})
        with transaction.atomic():
            # Locked first: a day that somebody else has just closed is not opened again by a request without the right.
            company = lock_by_id(Company, request.user.company_id)
            before = company.books_closed_until
            opens = before is not None and (day is None or day < before)
            if opens and not has_erp_action_permission(request.user, "accounting.period.reopen"):
                raise PermissionDenied("Only a company admin can open a closed period again.")
            company.books_closed_until = day
            company.save(update_fields=["books_closed_until", "updated_at"])
        return self._reply(company, None)

    @staticmethod
    def _reply(company, day):
        body = {"closed_until": company.books_closed_until, "drafts": drafts_until(company, day) if day else None}
        return Response(ClosingSerializer(body).data)
