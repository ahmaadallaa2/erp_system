from django.contrib.auth.decorators import login_not_required
from django.urls import path

from .activity import ActivityView
from .analytics import (
    DaysAPIView,
    FinanceDashboardAPIView,
    InventoryDashboardAPIView,
    OverviewDashboardAPIView,
    PurchasesDashboardAPIView,
    SalesDashboardAPIView,
)
from .branches import BranchViewSet
from .company import CompanyAPIView
from .dashboard import DashboardAPIView, DashboardSummaryAPIView
from .pictures import CompanyLogoView, PictureView

urlpatterns = [
    path("branches/", BranchViewSet.as_view({"get": "list", "post": "create"}), name="branch-list"),
    path(
        "branches/<uuid:pk>/",
        BranchViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update"}),
        name="branch-detail",
    ),
    path("company/", CompanyAPIView.as_view(), name="company"),
    path("activity/", ActivityView.as_view(), name="activity"),
    path("company/logo/", CompanyLogoView.as_view(), name="company-logo"),
    path("pictures/<str:token>/", login_not_required(PictureView.as_view()), name="picture"),
    path("dashboard/", DashboardAPIView.as_view(), name="dashboard"),
    path(
        "dashboard/summary/",
        DashboardSummaryAPIView.as_view(),
        name="dashboard-summary",
    ),
    path("dashboard/days/", DaysAPIView.as_view(), name="dashboard-days"),
    path("dashboard/overview/", OverviewDashboardAPIView.as_view(), name="dashboard-overview"),
    path("dashboard/sales/", SalesDashboardAPIView.as_view(), name="dashboard-sales"),
    path("dashboard/purchases/", PurchasesDashboardAPIView.as_view(), name="dashboard-purchases"),
    path("dashboard/inventory/", InventoryDashboardAPIView.as_view(), name="dashboard-inventory"),
    path("dashboard/finance/", FinanceDashboardAPIView.as_view(), name="dashboard-finance"),
]
