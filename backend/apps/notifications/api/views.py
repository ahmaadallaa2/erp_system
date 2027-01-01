from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.notifications import daily
from apps.notifications.models import Notification

TAGS = ["Notifications"]
SHOWN = 30


class NotificationSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.full_name", default=None)
    is_read = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = ["id", "kind", "actor_name", "record_id", "number", "detail", "created_at", "is_read"]

    def get_is_read(self, row) -> bool:
        return row.read_at is not None


class NotificationListSerializer(serializers.Serializer):
    unread = serializers.IntegerField()
    rows = NotificationSerializer(many=True, help_text=f"The newest {SHOWN}.")


class NotificationsView(APIView):
    """The messages of the signed-in user. Nobody reads those of someone else."""

    permission_classes = [IsAuthenticated]

    @extend_schema(
        summary="My notifications",
        tags=TAGS,
        parameters=[OpenApiParameter("count", bool, description="`true`: only the number of unread ones.")],
        responses=NotificationListSerializer,
    )
    def get(self, request):
        if request.user.company_id:
            daily.run(request.user.company)
        mine = Notification.objects.filter(user=request.user)
        only_count = request.query_params.get("count") == "true"
        rows = [] if only_count else mine.select_related("actor")[:SHOWN]
        return Response(NotificationListSerializer({"unread": mine.filter(read_at=None).count(), "rows": rows}).data)


class _ReadSerializer(serializers.Serializer):
    up_to = serializers.IntegerField(help_text="The newest id that was on the page. One that came later stays unread.")


class ReadView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(summary="Mark my notifications as read", tags=TAGS, request=_ReadSerializer, responses={204: None})
    def post(self, request):
        body = _ReadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        mine = Notification.objects.filter(user=request.user, read_at=None, pk__lte=body.validated_data["up_to"])
        mine.update(read_at=timezone.now())
        return Response(status=status.HTTP_204_NO_CONTENT)
