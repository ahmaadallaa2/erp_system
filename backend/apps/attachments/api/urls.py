from django.urls import path

from .views import AttachmentListView, AttachmentView

urlpatterns = [
    path("", AttachmentListView.as_view(), name="attachments"),
    path("<uuid:pk>/", AttachmentView.as_view(), name="attachment"),
]
