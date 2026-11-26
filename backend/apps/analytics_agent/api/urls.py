from django.urls import path

from .views import AnalyticsAskAPIView, AnalyticsToolsCatalogAPIView

urlpatterns = [
    path("tools/", AnalyticsToolsCatalogAPIView.as_view(), name="analytics-tools"),
    path("ask/", AnalyticsAskAPIView.as_view(), name="analytics-ask"),
]
