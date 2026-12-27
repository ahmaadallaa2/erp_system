from django.core.files.storage import default_storage
from django.http import FileResponse, Http404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services.pictures import clean_picture, name_from, picture_url, replace_picture
from apps.users.api.permissions import CanEditCompany, IsCompanyMember


TYPES = {"webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg"}


class PictureSerializer(serializers.Serializer):
    file = serializers.FileField(write_only=True, help_text="JPG, PNG or WebP, at most 5 MB.")


class PictureUrlSerializer(serializers.Serializer):
    picture = serializers.CharField(allow_null=True, help_text="Address of the picture, for an <img>. Works for a day or two.")


class PictureView(APIView):
    """The picture behind a signed address. The signature is the permission, as an <img> sends no token."""

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(summary="A picture", tags=["Core"], responses={(200, "image/webp"): OpenApiTypes.BINARY})
    def get(self, request, token):
        name = name_from(token) or ""
        # A picture that was set in the admin site is still in the format it came in.
        kind = TYPES.get(name.rpartition(".")[2].lower())
        if kind is None or not default_storage.exists(name):
            raise Http404
        reply = FileResponse(default_storage.open(name), content_type=kind)
        reply["Cache-Control"] = "private, max-age=86400, immutable"
        reply["X-Content-Type-Options"] = "nosniff"
        reply["Content-Security-Policy"] = "default-src 'none'; sandbox"
        return reply


def write_picture(request, record, field, side):
    """PUT a new picture on a record, or DELETE the one it has."""
    content = None
    if request.method == "PUT":
        body = PictureSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        content = clean_picture(body.validated_data["file"], side=side)
    replace_picture(record, field, content)
    return Response({"picture": picture_url(getattr(record, field))})


class CompanyLogoView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanEditCompany]
    parser_classes = [MultiPartParser]

    @extend_schema(
        summary="Set the logo of the company", tags=["Core"], request={"multipart/form-data": PictureSerializer}, responses=PictureUrlSerializer
    )
    def put(self, request):
        return write_picture(request, request.user.company, "logo", 600)

    @extend_schema(summary="Remove the logo", tags=["Core"], responses=PictureUrlSerializer)
    def delete(self, request):
        return write_picture(request, request.user.company, "logo", 600)
