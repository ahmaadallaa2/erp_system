from django.urls import path

from .views import NotificationsView, ReadView

urlpatterns = [
    path("", NotificationsView.as_view(), name="notifications"),
    path("read/", ReadView.as_view(), name="notifications-read"),
]
