from django.db import transaction
from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated

from apps.core.api import lists
from apps.core.api.pagination import OptionalPagination
from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.partners.models import DeliveryPlace, Partner, PartnerCategory
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember

METHODS = ["get", "post", "patch", "delete", "head", "options"]


class PartnerCategoryField(serializers.PrimaryKeyRelatedField):
    """A category of the company of the signed-in user."""

    def get_queryset(self):
        return PartnerCategory.objects.filter(company=self.context["request"].user.company_id)


class PartnerCategorySerializer(serializers.ModelSerializer):
    partner_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = PartnerCategory
        fields = ["id", "name", "is_active", "partner_count"]
        validators = []

    def validate_name(self, name):
        others = PartnerCategory.objects.filter(company=self.context["request"].user.company_id, name=name)
        if others.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("A category with this name already exists.")
        return name


@extend_schema(tags=["Partners"])
class PartnerCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = PartnerCategorySerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "partners.partner"
    erp_lines = True
    pagination_class = OptionalPagination
    http_method_names = METHODS

    def get_queryset(self):
        rows = PartnerCategory.objects.filter(company=self.request.user.company)
        rows = rows.annotate(partner_count=Count("partners", filter=Q(partners__is_deleted=False)))
        return lists.search(rows, self.request.query_params.get("search"), "name").order_by("name", "id")

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)

    def perform_destroy(self, instance):
        try:
            with transaction.atomic():
                log_change(instance, AuditLog.ACTION_DELETE, {"name": {"new": instance.name}})
                # The list does not count deleted partners, so they do not hold a category either.
                Partner.all_objects.filter(category=instance, is_deleted=True).update(category=None)
                instance.delete()
        except ProtectedError as error:
            raise ValidationError("Partners have this category. Close the category instead.") from error


class DeliveryPlaceSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeliveryPlace
        fields = ["id", "partner", "name", "address", "city", "phone", "is_active"]
        validators = []

    def validate_partner(self, partner):
        if partner.company_id != self.context["request"].user.company_id or partner.is_deleted:
            raise serializers.ValidationError("Selected partner does not belong to the user's company.")
        if self.instance and partner != self.instance.partner:
            raise serializers.ValidationError("A place stays with its customer.")
        return partner

    def validate(self, attrs):
        partner = attrs.get("partner") or self.instance.partner
        if partner.partner_type == Partner.PartnerType.SUPPLIER:
            raise serializers.ValidationError({"partner": "Selected partner is not a customer."})
        same = DeliveryPlace.objects.filter(partner=partner, name=attrs.get("name", getattr(self.instance, "name", "")))
        if same.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"name": "The customer has a place with this name already."})
        return attrs


@extend_schema(tags=["Partners"])
class DeliveryPlaceViewSet(viewsets.ModelViewSet):
    serializer_class = DeliveryPlaceSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "partners.partner"
    erp_lines = True
    http_method_names = METHODS

    def get_queryset(self):
        rows = DeliveryPlace.objects.filter(partner__company=self.request.user.company, partner__is_deleted=False)
        partner = self.request.query_params.get("partner")
        return rows.filter(partner=lists.uuid_parameter("partner", partner)) if partner else rows

    @transaction.atomic
    def perform_destroy(self, instance):
        log_change(instance, AuditLog.ACTION_DELETE, {"name": {"new": instance.name}})
        instance.delete()
