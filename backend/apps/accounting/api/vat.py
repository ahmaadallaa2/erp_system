from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounting.services.vat_report import RATED, vat_report
from apps.users.api.permissions import CanViewAccountingReports, IsCompanyMember, report_branch


def _money(**options):
    return serializers.DecimalField(max_digits=20, decimal_places=2, **options)


class VatPeriodSerializer(serializers.Serializer):
    start_date = serializers.DateField()
    end_date = serializers.DateField()

    def validate(self, attrs):
        if attrs["start_date"] > attrs["end_date"]:
            raise serializers.ValidationError({"end_date": "The period ends before it starts."})
        return attrs


class _AmountsSerializer(serializers.Serializer):
    taxable = _money()
    tax = _money()


class _CategorySerializer(_AmountsSerializer):
    category = serializers.ChoiceField(choices=RATED)


class VatReportSerializer(serializers.Serializer):
    sales = _CategorySerializer(many=True)
    sales_returns = _CategorySerializer(many=True)
    purchases = _CategorySerializer(many=True)
    purchase_returns = _CategorySerializer(many=True)
    expenses = _AmountsSerializer()
    output_tax = _money(help_text="VAT on sales.")
    input_tax = _money(help_text="VAT on purchases and expenses.")
    net_tax = _money(help_text="To pay; negative when the company gets VAT back.")
    ledger_net_tax = _money(help_text="The same figure from the VAT accounts of the ledger.")
    matches_ledger = serializers.BooleanField()


class VatReportAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewAccountingReports]

    @extend_schema(
        summary="VAT return of a period",
        tags=["Accounting Reports"],
        parameters=[VatPeriodSerializer],
        responses=VatReportSerializer,
    )
    def get(self, request):
        period = VatPeriodSerializer(data=request.query_params)
        period.is_valid(raise_exception=True)
        dates = period.validated_data
        report = vat_report(
            request.user.company, dates["start_date"], dates["end_date"], report_branch(request.user)
        )
        return Response(VatReportSerializer(report).data)
