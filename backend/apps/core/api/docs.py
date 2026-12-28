"""The API reference. In development it is open. In production a system admin opens it with a link that works for an hour."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.urls import reverse
from drf_spectacular.plumbing import set_query_parameters
from drf_spectacular.utils import extend_schema
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView
from rest_framework.permissions import BasePermission

from apps.users.roles import is_system_admin

SALT = "wethaq.docs"
HOUR = 60 * 60


def docs_link() -> str | None:
    """A page that a browser opens sends no token, so the address itself is signed. None: this server has no reference."""
    if not settings.API_DOCS_ENABLED:
        return None
    return f"{reverse('swagger-ui')}?key={signing.dumps('docs', salt=SALT)}"


class MayReadDocs(BasePermission):
    def has_permission(self, request, view):
        if settings.DEBUG or is_system_admin(request.user):
            return True
        try:
            return signing.loads(request.GET.get("key", ""), salt=SALT, max_age=HOUR) == "docs"
        except signing.BadSignature:
            return False


class SchemaView(SpectacularAPIView):
    permission_classes = [MayReadDocs]

    @extend_schema(exclude=True)
    def get(self, request, *args, **kwargs):
        # Some forms list the choices of the user's company. For a reader without an account there are none.
        if not request.user.is_authenticated:
            request.user = get_user_model()()
        return super().get(request, *args, **kwargs)


class _Page:
    """A page reads the schema with the key it was opened with."""

    permission_classes = [MayReadDocs]

    def _get_schema_url(self, request):
        return set_query_parameters(super()._get_schema_url(request), key=request.GET.get("key"))


class SwaggerView(_Page, SpectacularSwaggerView):
    pass


class RedocView(_Page, SpectacularRedocView):
    pass
