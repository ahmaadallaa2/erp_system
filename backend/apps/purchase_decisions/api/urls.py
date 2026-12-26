from django.urls import path

from .views import PurchaseDecisionViewSet as View

# `str`, not `uuid`: a wrong id gets the same JSON 404 as an unknown one. A 404 without JSON tells the page that the
# service is not on this server.
urlpatterns = [
    path("", View.as_view({"get": "list", "post": "create"}), name="purchase-decisions"),
    path("<str:pk>/", View.as_view({"get": "retrieve"}), name="purchase-decision"),
    path("<str:pk>/own-plan/", View.as_view({"post": "own_plan"}), name="purchase-decision-own-plan"),
    path("<str:pk>/recalculate/", View.as_view({"post": "recalculate"}), name="purchase-decision-recalculate"),
    path("<str:pk>/decide/", View.as_view({"post": "decide"}), name="purchase-decision-decide"),
    path("<str:pk>/outcome/", View.as_view({"get": "outcome"}), name="purchase-decision-outcome"),
]
