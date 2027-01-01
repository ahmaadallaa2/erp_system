from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _


class Notification(models.Model):
    """
    Something that happened and concerns one user. A plain model, not BaseModel: a message is not a change of the
    company's records, so it does not belong in the audit log.
    """

    class Kind(models.TextChoices):
        # Somebody waits for this user.
        TRANSFER_ASKED = "transfer_asked", _("طلب تحويل بانتظارك")
        ADVANCE_ASKED = "advance_asked", _("طلب سلفة بانتظارك")
        ADVANCE_TO_PAY = "advance_to_pay", _("سلفة معتمدة للصرف")
        PAYROLL_SENT = "payroll_sent", _("مسير رواتب بانتظارك")
        PAYROLL_TO_PAY = "payroll_to_pay", _("مسير معتمد للصرف")
        OWNER_MOVEMENT_SENT = "owner_movement_sent", _("حركة شريك بانتظارك")
        DISTRIBUTION_SENT = "distribution_sent", _("توزيع أرباح بانتظارك")
        LOTS_EXPIRE = "lots_expire", _("تشغيلات تنتهي صلاحيتها قريبًا")
        # An answer to something this user asked for.
        TRANSFER_APPROVED = "transfer_approved", _("قُبل طلب التحويل")
        TRANSFER_REJECTED = "transfer_rejected", _("رُفض طلب التحويل")
        ADVANCE_APPROVED = "advance_approved", _("اعتُمدت السلفة")
        ADVANCE_REJECTED = "advance_rejected", _("رُفضت السلفة")
        PAYROLL_APPROVED = "payroll_approved", _("اعتُمد المسير")
        PAYROLL_RETURNED = "payroll_returned", _("أُعيد المسير للتعديل")
        OWNER_MOVEMENT_APPROVED = "owner_movement_approved", _("اعتُمدت حركة الشريك")
        DISTRIBUTION_APPROVED = "distribution_approved", _("اعتُمد توزيع الأرباح")

    user = models.ForeignKey("users.User", on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=40, choices=Kind.choices)
    actor = models.ForeignKey("users.User", on_delete=models.SET_NULL, null=True, related_name="+")
    record_id = models.UUIDField(help_text=_("The document it is about. The kind says which one."))
    number = models.CharField(max_length=50)
    detail = models.CharField(max_length=300, blank=True, help_text=_("A name, a month or a reason."))
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = _("إشعار")
        verbose_name_plural = _("الإشعارات")
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["user", "-id"], name="notification_newest"),
            models.Index(fields=["user"], condition=Q(read_at=None), name="notification_unread"),
        ]

    def __str__(self):
        return f"{self.kind} {self.number}"


class DailyCheck(models.Model):
    """The day a company was last looked at for what is due (`notifications/daily.py`)."""

    company = models.OneToOneField("core.Company", on_delete=models.CASCADE, related_name="+", primary_key=True)
    day = models.DateField()
