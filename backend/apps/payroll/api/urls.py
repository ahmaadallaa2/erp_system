from rest_framework.routers import DefaultRouter

from .views import AdvanceViewSet, EmployeeViewSet, PayrollRunViewSet

router = DefaultRouter()
router.include_root_view = False
router.register("employees", EmployeeViewSet, basename="employees")
router.register("advances", AdvanceViewSet, basename="advances")
router.register("runs", PayrollRunViewSet, basename="payroll-runs")
urlpatterns = router.urls
