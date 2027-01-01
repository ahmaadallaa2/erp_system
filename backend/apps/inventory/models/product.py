import os
import uuid
from decimal import Decimal

from django.db import models
from django.db.models import Q
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.utils.translation import gettext_lazy as _

from apps.core.models.base import SoftDeleteModel
from apps.core.models.sequences import Sequence
from apps.core.models.company import Company
from apps.core.models.pricing import TaxCategory, TaxReason
from .category import Category
from .unit import Unit


def product_image_path(instance, filename):
    ext = filename.split('.')[-1]
    filename = f"{uuid.uuid4()}.{ext}"
    return os.path.join(f"company_{instance.company_id}/products/", filename)


class Product(SoftDeleteModel):
    """
    بطاقة المنتج الرئيسية.
    تعمل كـ Master Data لحركات المخزون والمبيعات.
    """

    PRODUCT_TYPES = (
        ('storable', _('منتج مخزني')),
        ('service', _('خدمة')),
        ('consumable', _('مستهلك')),
    )

    class Tracking(models.TextChoices):
        NONE = "none", _("بدون تتبع")
        SERIAL = "serial", _("رقم تسلسلي لكل قطعة")
        BATCH = "batch", _("تشغيلة بتاريخ صلاحية")

    class TrackedOn(models.TextChoices):
        BOTH = "both", _("عند الدخول والخروج")
        IN = "in", _("عند الدخول")
        OUT = "out", _("عند الخروج")

    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='products',
        verbose_name=_("الشركة")
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='products',
        verbose_name=_("التصنيف")
    )
    unit = models.ForeignKey(
        Unit,
        on_delete=models.PROTECT,
        related_name='products',
        verbose_name=_("وحدة القياس")
    )

    name = models.CharField(_("اسم المنتج"), max_length=255)
    sku = models.CharField(_("كود المنتج"), max_length=100, blank=True)
    barcode = models.CharField(_("باركود"), max_length=100, null=True, blank=True)
    product_type = models.CharField(
        _("نوع المنتج"),
        max_length=20,
        choices=PRODUCT_TYPES,
        default='storable'
    )

    image = models.ImageField(_("صورة المنتج"), upload_to=product_image_path, null=True, blank=True)
    description = models.TextField(_("وصف تفصيلي"), null=True, blank=True)

    cost_price = models.DecimalField(
        _("سعر التكلفة الافتراضي"), max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    average_cost = models.DecimalField(_("متوسط التكلفة"), max_digits=12, decimal_places=2, default=Decimal("0.00"))
    sale_price = models.DecimalField(_("سعر البيع الافتراضي"), max_digits=12, decimal_places=2, default=Decimal("0.00"))
    # For the unit of the product, after the discounts of the line and of the invoice. Empty: no limit.
    minimum_price = models.DecimalField(
        _("أقل سعر بيع"), max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)]
    )
    reorder_point = models.DecimalField(_("حد الطلب"), max_digits=10, decimal_places=2, default=Decimal("0.00"))

    # Per warehouse, as the reorder point is. Empty: no maximum.
    maximum_stock = models.DecimalField(
        _("الحد الأقصى للمخزون"), max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)]
    )

    # Serial numbers, or batches with dates. `tracked_on` says when they have to be named.
    tracking = models.CharField(_("التتبع"), max_length=10, choices=Tracking.choices, default=Tracking.NONE)
    tracked_on = models.CharField(_("وقت التتبع"), max_length=10, choices=TrackedOn.choices, default=TrackedOn.BOTH)
    part_number = models.CharField(_("رقم القطعة"), max_length=100, blank=True, default="")
    brand = models.CharField(_("العلامة التجارية"), max_length=100, blank=True, default="")
    origin_country = models.CharField(_("بلد المنشأ"), max_length=100, blank=True, default="")
    size = models.CharField(_("المقاس"), max_length=50, blank=True, default="")
    color = models.CharField(_("اللون"), max_length=50, blank=True, default="")
    main_supplier = models.ForeignKey(
        "partners.Partner",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="main_products",
        verbose_name=_("المورّد الرئيسي"),
    )

    tax_category = models.CharField(
        _("فئة الضريبة"),
        max_length=1,
        choices=TaxCategory.choices,
        default=TaxCategory.STANDARD,
        help_text=_("يُستخدم عند تسجيل الشركة في ضريبة القيمة المضافة."),
    )

    tax_reason = models.CharField(
        _("سبب عدم فرض الضريبة"), max_length=20, choices=TaxReason.choices, blank=True, default=""
    )

    income_account = models.ForeignKey(
        'accounting.Account',
        on_delete=models.RESTRICT,
        related_name='income_products',
        null=True,
        blank=True,
        verbose_name=_("حساب الإيرادات"),
        help_text=_("إذا تُرِك فارغاً، سيتم استخدام حساب الإيرادات الخاص بتصنيف المنتج.")
    )
    expense_account = models.ForeignKey(
        'accounting.Account',
        on_delete=models.RESTRICT,
        related_name='expense_products',
        null=True,
        blank=True,
        verbose_name=_("حساب المصروفات / التكلفة"),
        help_text=_("إذا تُرِك فارغاً، سيتم استخدام حساب التكلفة الخاص بتصنيف المنتج.")
    )

    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("منتج")
        verbose_name_plural = _("المنتجات")
        ordering = ['company', 'name']
        constraints = [
            models.UniqueConstraint(
                fields=['company', 'sku'],
                condition=Q(is_deleted=False),
                name='unique_active_sku_per_company'
            )
        ]
        indexes = [
            models.Index(fields=["company", "brand"], name="product_brand_idx"),
        ]

    def __str__(self):
        return f"[{self.sku}] {self.name}"

    def clean(self):
        super().clean()

        if self.category and self.category.company_id != self.company_id:
            raise ValidationError(_("التصنيف المختار لا يتبع نفس الشركة."))

        # فعّل السطور دي لو الحسابات مرتبطة بشركة
        if self.income_account and hasattr(self.income_account, 'company_id'):
            if self.income_account.company_id != self.company_id:
                raise ValidationError(_("حساب الإيرادات لا يتبع نفس الشركة."))

        if self.expense_account and hasattr(self.expense_account, 'company_id'):
            if self.expense_account.company_id != self.company_id:
                raise ValidationError(_("حساب المصروفات لا يتبع نفس الشركة."))

    def save(self, *args, **kwargs):
        if not self.sku:
            if not self.company_id:
                raise ValueError("Product must have a company before generating SKU.")

            seq_key = f"product_sku_comp_{self.company_id}"
            self.sku = Sequence.next_number(seq_key, prefix='PROD-', padding=6)

        self.full_clean()
        super().save(*args, **kwargs)
