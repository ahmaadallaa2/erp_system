from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.attachments import services
from apps.core.models import Attachment
from apps.users.api.permissions import IsCompanyMember

from .serializers import AttachmentSerializer, RecordSerializer, UploadSerializer

TAGS = ["Attachments"]


class _View(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember]

    def record(self, kind, pk):
        record = services.find_record(self.request.user, kind, pk)
        if record is None:
            raise Http404
        return record

    def answer(self, rows, **more):
        return Response(AttachmentSerializer(rows, context={"request": self.request}, **more).data)


class AttachmentListView(_View):
    parser_classes = [MultiPartParser]

    @extend_schema(
        summary="The files of a record", tags=TAGS, parameters=[RecordSerializer], responses=AttachmentSerializer(many=True)
    )
    def get(self, request):
        asked = RecordSerializer(data=request.query_params)
        asked.is_valid(raise_exception=True)
        record = self.record(asked.validated_data["on"], asked.validated_data["id"])
        return self.answer(services.of(record), many=True)

    @extend_schema(
        summary="Add a file to a record",
        description="For whoever may write records of this kind, also after the record is posted.",
        tags=TAGS,
        request={"multipart/form-data": UploadSerializer},
        responses={201: AttachmentSerializer},
    )
    def post(self, request):
        body = UploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        record = self.record(data["on"], data["id"])
        if not services.may(request.user, record, data["on"], "create"):
            raise PermissionDenied()
        reply = self.answer(services.attach(request.user, record, data["file"], data["note"]))
        reply.status_code = status.HTTP_201_CREATED
        return reply


class AttachmentView(_View):
    def attachment(self, pk):
        """Reading the record is what opens its files."""
        found = get_object_or_404(Attachment.objects.select_related("content_type", "created_by"), pk=pk)
        kind = services.kind_of(found)
        if kind is None:
            raise Http404
        self.record(kind, found.object_id)
        return found

    @extend_schema(summary="Download a file", tags=TAGS, responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    def get(self, request, pk):
        found = self.attachment(pk)
        try:
            content = found.file.open("rb")
        except FileNotFoundError as exc:
            raise Http404 from exc
        kind = services.TYPES.get(found.file_type, "application/octet-stream")
        reply = FileResponse(content, as_attachment=True, filename=found.name, content_type=kind)
        reply["X-Content-Type-Options"] = "nosniff"
        reply["Content-Security-Policy"] = "default-src 'none'; sandbox"
        return reply

    @extend_schema(summary="Delete a file", description="For whoever added it, and the company admin.", tags=TAGS)
    def delete(self, request, pk):
        found = self.attachment(pk)
        if not services.may_delete(request.user, found):
            raise PermissionDenied()
        found.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
