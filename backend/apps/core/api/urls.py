from django.urls import path

from .branches import BranchViewSet
from .dashboard import DashboardSummaryAPIView

urlpatterns = [
    path("branches/", BranchViewSet.as_view({"get": "list"}), name="branch-list"),
    path(
        "dashboard/summary/",
        DashboardSummaryAPIView.as_view(),
        name="dashboard-summary",
    ),
]
