from django.conf import settings
from django.conf.urls.static import static
from django.http import JsonResponse
from django.urls import include, path

from apps.core.api.docs import RedocView, SchemaView, SwaggerView


def root_view(request):
    """What answers here. The pages are the web app (frontend/), which has an address of its own."""
    return JsonResponse({"name": "Wethaq ERP API", "status": "ok"})


def health_view(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("", root_view, name="root"),
    path("health/", health_view, name="health"),

    path("api/", include("apps.core.api.urls")),
    path("api/auth/", include("apps.users.api.urls")),
    path("api/partners/", include("apps.partners.api.urls")),
    path("api/inventory/", include("apps.inventory.api.urls")),
    path("api/sales/", include("apps.sales.api.urls")),
    path("api/purchases/decisions/", include("apps.purchase_decisions.api.urls")),
    path("api/purchases/", include("apps.purchases.api.urls")),
    path("api/returns/", include("apps.returns.api.urls")),
    path("api/imports/", include("apps.imports.api.urls")),
    path("api/attachments/", include("apps.attachments.api.urls")),
    path("api/notifications/", include("apps.notifications.api.urls")),
    path("api/orders/", include("apps.orders.api.urls")),
    path("api/owners/", include("apps.owners.api.urls")),
    path("api/payroll/", include("apps.payroll.api.urls")),
    path("api/zatca/", include("apps.zatca.api.urls")),
    path("api/accounting/", include("apps.accounting.api.urls")),
    path("api/ai-assistant/", include("apps.ai_assistant.api.urls")),
    path("api/analytics/", include("apps.analytics_agent.api.urls")),
]

# Who may read them: apps/core/api/docs.py. API_DOCS_ENABLED=False removes the routes entirely.
if settings.API_DOCS_ENABLED:
    urlpatterns += [
        path("api/schema/", SchemaView.as_view(), name="schema"),
        path("api/docs/", SwaggerView.as_view(url_name="schema"), name="swagger-ui"),
        path("api/redoc/", RedocView.as_view(url_name="schema"), name="redoc"),
    ]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
