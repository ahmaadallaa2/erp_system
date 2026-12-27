from django.apps import AppConfig


class AttachmentsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.attachments"
    verbose_name = "Attachments of documents"

    def ready(self):
        from apps.attachments import services  # noqa: F401  (deletes the files of a deleted record)
