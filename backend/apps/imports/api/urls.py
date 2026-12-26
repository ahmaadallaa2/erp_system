from django.urls import path

from .views import ImportView, TemplateView

urlpatterns = [
    path("<str:kind>/", ImportView.as_view(), name="import"),
    path("<str:kind>/template/", TemplateView.as_view(), name="import-template"),
]
