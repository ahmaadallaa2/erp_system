from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views import SalesInvoiceViewSet, SalesInvoiceItemViewSet
from .views.profit import ProfitAPIView, ProfitLinesAPIView
from .views.reps import CollectionsAPIView, SalesRepViewSet, SalesTargetViewSet

router = DefaultRouter()
router.register("invoices", SalesInvoiceViewSet, basename="sales-invoices")
router.register("invoice-items", SalesInvoiceItemViewSet, basename="sales-invoice-items")
router.register("reps", SalesRepViewSet, basename="sales-reps")
router.register("targets", SalesTargetViewSet, basename="sales-targets")

urlpatterns = [
    path("collections/", CollectionsAPIView.as_view(), name="sales-collections"),
    path("profit/", ProfitAPIView.as_view(), name="sales-profit"),
    path("profit/lines/", ProfitLinesAPIView.as_view(), name="sales-profit-lines"),
    path("", include(router.urls)),
]
