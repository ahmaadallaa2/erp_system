from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .details import DeliveryPlaceViewSet, PartnerCategoryViewSet
from .statement import AgeingAPIView
from .views import PartnerViewSet

router = DefaultRouter()
router.register("partners", PartnerViewSet, basename="partners")
router.register("categories", PartnerCategoryViewSet, basename="partner-categories")
router.register("places", DeliveryPlaceViewSet, basename="delivery-places")

urlpatterns = [
    path("ageing/", AgeingAPIView.as_view(), name="partner-ageing"),
    path("", include(router.urls)),
]
