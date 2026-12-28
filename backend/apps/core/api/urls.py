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
from .system import (
    CompanyDetailView,
    CompanyListView,
    DocsLinkView,
    FiscalYearDetailView,
    FiscalYearListView,
    NumberingView,
    SystemSettingsView,
)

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
    path("pictures/<str:token>/", PictureView.as_view(), name="picture"),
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
    path("system/companies/", CompanyListView.as_view(), name="system-companies"),
    path("system/companies/<uuid:pk>/", CompanyDetailView.as_view(), name="system-company"),
    path("system/companies/<uuid:pk>/years/", FiscalYearListView.as_view(), name="system-years"),
    path("system/companies/<uuid:pk>/numbers/", NumberingView.as_view(), name="system-numbers"),
    path("system/years/<uuid:pk>/", FiscalYearDetailView.as_view(), name="system-year"),
    path("system/settings/", SystemSettingsView.as_view(), name="system-settings"),
    path("system/docs/", DocsLinkView.as_view(), name="system-docs"),
]
