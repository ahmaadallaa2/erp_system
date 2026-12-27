from rest_framework import serializers

from apps.attachments.services import KINDS, MAX_FILES, MAX_MB, may_delete
from apps.core.models import Attachment


class RecordSerializer(serializers.Serializer):
    on = serializers.ChoiceField(choices=list(KINDS), help_text="What the record is.")
    id = serializers.UUIDField(help_text="The id of the record.")


class UploadSerializer(RecordSerializer):
    file = serializers.FileField(
        help_text=f"PDF, JPG, PNG, WebP, XLSX or DOCX, at most {MAX_MB} MB. A record holds at most {MAX_FILES} files."
    )
    note = serializers.CharField(max_length=1000, allow_blank=True, default="")


class AttachmentSerializer(serializers.ModelSerializer):
    size = serializers.SerializerMethodField(help_text="In bytes. Null: the file is missing on the server.")
    added_by = serializers.CharField(source="created_by.full_name", default=None)
    may_delete = serializers.SerializerMethodField()

    class Meta:
        model = Attachment
        fields = ["id", "name", "note", "file_type", "size", "added_by", "created_at", "may_delete"]

    def get_size(self, attachment) -> int | None:
        try:
            return attachment.file.size
        except OSError:
            return None

    def get_may_delete(self, attachment) -> bool:
        return may_delete(self.context["request"].user, attachment)
