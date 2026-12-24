from django.urls import path

from .branches import BranchViewSet
from .company import CompanyAPIView
from .dashboard import DashboardAPIView, DashboardSummaryAPIView

urlpatterns = [
    path("branches/", BranchViewSet.as_view({"get": "list", "post": "create"}), name="branch-list"),
    path(
        "branches/<uuid:pk>/",
        BranchViewSet.as_view({"get": "retrieve", "put": "update", "patch": "partial_update"}),
        name="branch-detail",
    ),
    path("company/", CompanyAPIView.as_view(), name="company"),
    path("dashboard/", DashboardAPIView.as_view(), name="dashboard"),
    path(
        "dashboard/summary/",
        DashboardSummaryAPIView.as_view(),
        name="dashboard-summary",
    ),
]
