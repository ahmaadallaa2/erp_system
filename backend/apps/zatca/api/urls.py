from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import EInvoiceViewSet, LinkAPIView, QrAPIView, UnitAPIView

router = DefaultRouter()
router.register("documents", EInvoiceViewSet, basename="e-invoices")

urlpatterns = [
    path("unit/", UnitAPIView.as_view(), name="zatca-unit"),
    path("unit/link/", LinkAPIView.as_view(), name="zatca-link"),
    path("qr/", QrAPIView.as_view(), name="zatca-qr"),
    path("", include(router.urls)),
]
