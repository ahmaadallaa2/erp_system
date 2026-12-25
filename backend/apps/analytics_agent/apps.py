from django.apps import AppConfig


class AnalyticsAgentConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.analytics_agent"
    verbose_name = "Analytics agent"

    def ready(self):
        from apps.analytics_agent import checks  # noqa: F401
