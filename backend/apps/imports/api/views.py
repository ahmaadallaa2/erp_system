from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services.clock import dashboard_today
from apps.imports.columns import COLUMNS
from apps.imports.services import IMPORTERS, NEEDS
from apps.imports.workbook import template
from apps.inventory.models import Unit, Warehouse
from apps.users.api.permissions import IsCompanyMember
from apps.users.roles import has_erp_action_permission, user_can_access_branch_id

TAGS = ["Import"]
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
KIND = OpenApiParameter("kind", str, OpenApiParameter.PATH, enum=list(COLUMNS))


class MayImport(BasePermission):
    """Whoever may create the records one by one may import them."""

    message = "User does not have permission to perform this ERP action."

    def has_permission(self, request, view):
        needed = NEEDS.get(view.kwargs["kind"])
        return needed is not None and has_erp_action_permission(request.user, needed)


class ImportSerializer(serializers.Serializer):
    file = serializers.FileField(help_text="An .xlsx file of at most 5 MB and 2000 rows.")
    save = serializers.BooleanField(default=False, help_text="`false` only checks the file.")
    warehouse = serializers.UUIDField(required=False, help_text="Opening stock only.")
    date = serializers.DateField(required=False, help_text="Opening stock only. Default: today.")

    def validate_warehouse(self, value):
        user = self.context["request"].user
        warehouse = Warehouse.objects.filter(company=user.company, is_active=True, pk=value).first()
        if warehouse is None or not user_can_access_branch_id(user, warehouse.branch_id):
            raise serializers.ValidationError("Selected warehouse is outside the user's branch access.")
        return warehouse


class ImportErrorSerializer(serializers.Serializer):
    row = serializers.IntegerField(help_text="As Excel numbers it.")
    column = serializers.CharField()
    message = serializers.CharField()


class ImportDocumentSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    code = serializers.CharField()


class ImportReportSerializer(serializers.Serializer):
    kind = serializers.CharField()
    total = serializers.IntegerField()
    new = serializers.IntegerField()
    updated = serializers.IntegerField()
    error_count = serializers.IntegerField()
    errors = ImportErrorSerializer(many=True, help_text="The first 200.")
    ignored_columns = serializers.ListField(child=serializers.CharField())
    new_categories = serializers.ListField(child=serializers.CharField(), help_text="Created with the products.")
    saved = serializers.BooleanField()
    document = ImportDocumentSerializer(allow_null=True, help_text="The draft receipt of opening stock.")


class ImportView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, MayImport]
    parser_classes = [MultiPartParser]

    @extend_schema(
        summary="Check an Excel file, or save it",
        description="With `save` it is saved only when no row has an error: all of it, or nothing.",
        tags=TAGS,
        parameters=[KIND],
        request={"multipart/form-data": ImportSerializer},
        responses=ImportReportSerializer,
    )
    def post(self, request, kind):
        serializer = ImportSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        importer = IMPORTERS[kind](
            request, data["file"], warehouse=data.get("warehouse"), date=data.get("date") or dashboard_today()
        )
        return Response(ImportReportSerializer(importer.run(data["save"])).data)


class TemplateView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, MayImport]

    @extend_schema(
        summary="The empty Excel file to fill in",
        tags=TAGS,
        parameters=[KIND, OpenApiParameter("lang", str, enum=["ar", "en"], default="ar")],
        responses={(200, XLSX): OpenApiTypes.BINARY},
    )
    def get(self, request, kind):
        lang = "en" if request.query_params.get("lang") == "en" else "ar"
        lists = {}
        if kind == "products":
            lists["unit"] = list(Unit.objects.filter(is_deleted=False, is_active=True).values_list("name", flat=True)[:100])
        reply = HttpResponse(template(COLUMNS[kind], lang, lists), content_type=XLSX)
        reply["Content-Disposition"] = f'attachment; filename="wethaq-{kind}.xlsx"'
        return reply
