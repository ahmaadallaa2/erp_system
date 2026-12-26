from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .statement import AgeingAPIView
from .views import PartnerViewSet

router = DefaultRouter()
router.register("partners", PartnerViewSet, basename="partners")

urlpatterns = [
    path("ageing/", AgeingAPIView.as_view(), name="partner-ageing"),
    path("", include(router.urls)),
]
