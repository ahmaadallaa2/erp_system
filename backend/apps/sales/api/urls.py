from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views import SalesInvoiceViewSet, SalesInvoiceItemViewSet
from .views.prices import (
    CustomerPriceViewSet,
    PriceChangeViewSet,
    PriceLevelViewSet,
    ProductPriceViewSet,
    SuggestedPricesAPIView,
)
from .views.profit import ProfitAPIView, ProfitLinesAPIView
from .views.reps import CollectionsAPIView, SalesRepViewSet, SalesTargetViewSet

router = DefaultRouter()
router.register("invoices", SalesInvoiceViewSet, basename="sales-invoices")
router.register("invoice-items", SalesInvoiceItemViewSet, basename="sales-invoice-items")
router.register("reps", SalesRepViewSet, basename="sales-reps")
router.register("targets", SalesTargetViewSet, basename="sales-targets")
router.register("price-levels", PriceLevelViewSet, basename="price-levels")
router.register("product-prices", ProductPriceViewSet, basename="product-prices")
router.register("customer-prices", CustomerPriceViewSet, basename="customer-prices")
router.register("price-changes", PriceChangeViewSet, basename="price-changes")

urlpatterns = [
    path("prices/", SuggestedPricesAPIView.as_view(), name="suggested-prices"),
    path("collections/", CollectionsAPIView.as_view(), name="sales-collections"),
    path("profit/", ProfitAPIView.as_view(), name="sales-profit"),
    path("profit/lines/", ProfitLinesAPIView.as_view(), name="sales-profit-lines"),
    path("", include(router.urls)),
]
