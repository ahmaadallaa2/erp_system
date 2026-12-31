from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views.stock_counts import StockCountViewSet
from .views.transfer_requests import TransferRequestViewSet
from .views.reports import (
    ProductMovementHistoryReportAPIView,
    WarehouseBalanceReportAPIView,
)
from .views import (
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
router.register("product-units", ProductUnitViewSet, basename="product-units")
router.register("products", ProductViewSet, basename="products")
router.register("warehouses", WarehouseViewSet, basename="warehouses")
router.register("stock-transactions", StockTransactionViewSet, basename="stock-transactions")
router.register("stock-movements", StockMovementViewSet, basename="stock-movements")
router.register("stock-counts", StockCountViewSet, basename="stock-counts")
router.register("transfer-requests", TransferRequestViewSet, basename="transfer-requests")
router.register("stock-balances", StockBalanceViewSet, basename="stock-balances")

urlpatterns = [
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
