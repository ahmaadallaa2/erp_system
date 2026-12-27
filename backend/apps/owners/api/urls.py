from rest_framework.routers import DefaultRouter

from .views import DistributionViewSet, MovementViewSet, OwnerViewSet, ShareTableViewSet

router = DefaultRouter()
router.include_root_view = False
router.register("shares", ShareTableViewSet, basename="owner-shares")
router.register("movements", MovementViewSet, basename="owner-movements")
router.register("distributions", DistributionViewSet, basename="owner-distributions")
router.register("", OwnerViewSet, basename="owners")
urlpatterns = router.urls
