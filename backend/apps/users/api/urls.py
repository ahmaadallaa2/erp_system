from django.urls import path
from rest_framework.routers import SimpleRouter

from .views import (
    ChangePasswordAPIView,
    ContextAPIView,
    ForgotPasswordAPIView,
    LoginAPIView,
    MeAPIView,
    RefreshAPIView,
    ResetPasswordAPIView,
    UserViewSet,
)

router = SimpleRouter()
router.register("users", UserViewSet, basename="users")

urlpatterns = [
    path("login/", LoginAPIView.as_view(), name="api-login"),
    path("refresh/", RefreshAPIView.as_view(), name="api-refresh"),
    path("password/forgot/", ForgotPasswordAPIView.as_view(), name="api-password-forgot"),
    path("password/reset/", ResetPasswordAPIView.as_view(), name="api-password-reset"),
    path("me/", MeAPIView.as_view(), name="api-me"),
    path("me/password/", ChangePasswordAPIView.as_view(), name="api-me-password"),
    path("context/", ContextAPIView.as_view(), name="api-context"),
    *router.urls,
]
