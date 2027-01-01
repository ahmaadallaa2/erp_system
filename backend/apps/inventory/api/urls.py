from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views.stock_counts import StockCountViewSet
from .views.transfer_requests import TransferRequestViewSet
from .views.lots import LotViewSet
from .views.reports import (
    ProductMovementHistoryReportAPIView,
    WarehouseBalanceReportAPIView,
)
from .views.stock_reports import (
    DifferencesAPIView,
    NotSoldAPIView,
    OverMaximumAPIView,
    StockAgeAPIView,
    StockAtAPIView,
)
from .views import (
    ProductAttributeViewSet,
    CategoryViewSet,
    ProductUnitViewSet,
    ProductViewSet,
    UnitViewSet,
    WarehouseViewSet,
    StockTransactionViewSet,
    StockMovementViewSet,
    StockBalanceViewSet,
)

router = DefaultRouter()
router.register("units", UnitViewSet, basename="units")
router.register("categories", CategoryViewSet, basename="categories")
router.register("product-attributes", ProductAttributeViewSet, basename="product-attributes")
router.register("product-units", ProductUnitViewSet, basename="product-units")
router.register("products", ProductViewSet, basename="products")
router.register("warehouses", WarehouseViewSet, basename="warehouses")
router.register("stock-transactions", StockTransactionViewSet, basename="stock-transactions")
router.register("stock-movements", StockMovementViewSet, basename="stock-movements")
router.register("stock-counts", StockCountViewSet, basename="stock-counts")
router.register("transfer-requests", TransferRequestViewSet, basename="transfer-requests")
router.register("lots", LotViewSet, basename="lots")
router.register("stock-balances", StockBalanceViewSet, basename="stock-balances")

urlpatterns = [
    path("reports/over-maximum/", OverMaximumAPIView.as_view(), name="over-maximum-report"),
    path("reports/stock-at/", StockAtAPIView.as_view(), name="stock-at-report"),
    path("reports/stock-age/", StockAgeAPIView.as_view(), name="stock-age-report"),
    path("reports/not-sold/", NotSoldAPIView.as_view(), name="not-sold-report"),
    path("reports/differences/", DifferencesAPIView.as_view(), name="stock-differences-report"),
    path(
        "reports/product-movements/",
        ProductMovementHistoryReportAPIView.as_view(),
        name="product-movement-history-report",
    ),
    path(
        "reports/warehouse-balances/",
        WarehouseBalanceReportAPIView.as_view(),
        name="warehouse-balance-report",
    ),
    path("", include(router.urls)),
]
