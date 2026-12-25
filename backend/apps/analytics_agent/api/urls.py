from django.urls import path

from apps.analytics_agent.api import views

urlpatterns = [
    path("ask/", views.AskAPIView.as_view(), name="analytics-ask"),
    path("tools/", views.ToolListAPIView.as_view(), name="analytics-tools"),
    path("conversations/", views.ConversationListAPIView.as_view(), name="analytics-conversations"),
    path("conversations/<uuid:pk>/", views.ConversationAPIView.as_view(), name="analytics-conversation"),
    path("traces/", views.TraceListAPIView.as_view(), name="analytics-traces"),
    path("traces/<uuid:pk>/", views.TraceAPIView.as_view(), name="analytics-trace"),
]
