from datetime import datetime, time, timedelta

from django.http import Http404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.attachments.services import KINDS as DOCUMENTS
from apps.attachments.services import find_record
from apps.core.models import AuditLog
from apps.core.services import activity
from apps.users.models import User
from apps.users.api.permissions import HasERPActionPermission, IsCompanyMember


class CanViewActivity(HasERPActionPermission):
    action = "core.activity.view"


class ActivityQuerySerializer(serializers.Serializer):
    user = serializers.UUIDField(required=False)
    kind = serializers.ChoiceField(required=False, choices=list(activity.KINDS))
    action = serializers.ChoiceField(required=False, choices=[code for code, _ in AuditLog.ACTION_CHOICES])
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
    on = serializers.ChoiceField(required=False, choices=list(DOCUMENTS), help_text="With `id`: the changes of one record.")
    id = serializers.UUIDField(required=False)
    before = serializers.IntegerField(required=False, help_text="`next` of the part before.")

    def validate(self, attrs):
        if ("on" in attrs) != ("id" in attrs):
            raise serializers.ValidationError({"id": "Send `on` and `id` together."})
        return attrs


class _ChangeSerializer(serializers.Serializer):
    field = serializers.CharField()
    label = serializers.CharField(help_text="The name of the field, in Arabic.")
    old = serializers.CharField(allow_null=True)
    new = serializers.CharField(allow_null=True)


class StepSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    at = serializers.DateTimeField()
    user = serializers.UUIDField(source="user.pk", default=None, allow_null=True)
    user_name = serializers.CharField(source="user.full_name", default=None, allow_null=True)
    action = serializers.CharField()
    kind = serializers.CharField()
    record = serializers.CharField(source="object_id")
    name = serializers.CharField(source="label")
    exists = serializers.BooleanField(help_text="False: the record was deleted, so there is no page to open.")
    changes = _ChangeSerializer(many=True)


class _PersonSerializer(serializers.Serializer):
    id = serializers.UUIDField(source="pk")
    name = serializers.CharField(source="full_name")


class ActivitySerializer(serializers.Serializer):
    rows = StepSerializer(many=True)
    people = _PersonSerializer(many=True, help_text="Who to choose from in a filter. Only in the first part of the whole log.")
    next = serializers.IntegerField(allow_null=True, help_text="Send it as `before` to read on. Null: nothing is left.")


class ActivityView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewActivity]

    @extend_schema(
        summary="Who changed what, newest first",
        description="Changes of one person to one record within ten minutes are one row.",
        tags=["Core"],
        parameters=[ActivityQuerySerializer],
        responses=ActivitySerializer,
    )
    def get(self, request):
        query = ActivityQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        asked = query.validated_data
        if "on" in asked:
            record = find_record(request.user, asked["on"], asked["id"])
            if record is None:
                raise Http404
            rows = activity.rows_of_record(record)
        else:
            rows = activity.rows_of(request.user.company, kinds=[asked["kind"]] if "kind" in asked else None)
        if "user" in asked:
            rows = rows.filter(user=asked["user"])
        if "action" in asked:
            rows = rows.filter(action=asked["action"])
        if "date_from" in asked:
            rows = rows.filter(timestamp__gte=_midnight(asked["date_from"]))
        if "date_to" in asked:
            rows = rows.filter(timestamp__lt=_midnight(asked["date_to"] + timedelta(days=1)))
        steps, following = activity.read(rows, asked.get("before"))
        whole = "on" not in asked and "before" not in asked
        people = User.objects.filter(company=request.user.company).order_by("full_name") if whole else []
        return Response(ActivitySerializer({"rows": steps, "next": following, "people": people}).data)


def _midnight(day):
    return timezone.make_aware(datetime.combine(day, time.min))
