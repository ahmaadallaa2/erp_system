"""Files on documents: a receipt on an expense, the PDF of a supplier's invoice. Rules and reasons: ADR-0016."""

import os
from dataclasses import dataclass
from zipfile import BadZipFile, ZipFile

from django.apps import apps
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from apps.core.models import Attachment
from apps.core.services.pictures import open_picture
from apps.users.roles import has_erp_action_permission, user_can_access_branch_object

MAX_MB = 10
MAX_FILES = 10


@dataclass(frozen=True)
class Kind:
    model: str
    """`app.Model`."""
    resource: str
    """The resource of the permissions. `{kind}` is the kind of the record: sales or purchases."""

    def model_class(self):
        return apps.get_model(self.model)


KINDS = {
    "sales_invoice": Kind("sales.SalesInvoice", "sales.invoice"),
    "purchase_invoice": Kind("purchases.PurchaseInvoice", "purchases.invoice"),
    "return": Kind("returns.InvoiceReturn", "{kind}.return"),
    "order": Kind("orders.Order", "{kind}.order"),
    "payment": Kind("accounting.Payment", "accounting.payment"),
    "expense": Kind("accounting.Expense", "accounting.expense"),
    "journal_entry": Kind("accounting.JournalEntry", "accounting.journal_entry"),
    "stock_transaction": Kind("inventory.StockTransaction", "inventory.stock_transaction"),
    "partner": Kind("partners.Partner", "partners.partner"),
    "owner_movement": Kind("owners.Movement", "owners.movement"),
    "employee": Kind("payroll.Employee", "payroll.employee"),
    "advance": Kind("payroll.Advance", "payroll.advance"),
}
_KIND_OF = {kind.model.lower(): name for name, kind in KINDS.items()}

# What a browser shows by itself; any other type is only downloaded.
TYPES = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def may(user, record, kind, verb):
    """The attachments of a document follow the permissions of the document."""
    # The files of a supplier are price lists and contracts.
    if kind == "partner" and record.partner_type != "customer" and not has_erp_action_permission(user, "purchases.invoice.view"):
        return False
    resource = KINDS[kind].resource.format(kind=getattr(record, "kind", ""))
    return has_erp_action_permission(user, f"{resource}.{verb}")


def find_record(user, kind, pk):
    """The record, when it is in the user's company and branch and the user may read it. Otherwise None."""
    model = KINDS[kind].model_class()
    rows = model.objects.filter(company=user.company, pk=pk)
    if any(field.name == "is_deleted" for field in model._meta.fields):
        rows = rows.filter(is_deleted=False)
    record = rows.first()
    if record is None or not user_can_access_branch_object(user, record) or not may(user, record, kind, "view"):
        return None
    return record


def kind_of(attachment):
    content_type = attachment.content_type
    return _KIND_OF.get(f"{content_type.app_label}.{content_type.model}")


def of(record):
    content_type = ContentType.objects.get_for_model(record)
    return Attachment.objects.filter(content_type=content_type, object_id=str(record.pk)).select_related("created_by")


def _extension(name):
    return os.path.splitext(name)[1][1:].lower()


def check_file(file):
    """The content must be what the name says, so nobody opens a program that is called receipt.pdf."""
    extension = _extension(file.name)
    if extension not in TYPES:
        raise ValidationError({"file": "Choose a PDF, a picture (JPG, PNG, WebP), an Excel or a Word file."})
    if file.size > MAX_MB * 1024 * 1024:
        raise ValidationError({"file": f"The file is larger than {MAX_MB} MB."})
    if extension in ("jpg", "jpeg", "png", "webp"):
        open_picture(file)
    elif extension == "pdf":
        file.seek(0)
        if b"%PDF-" not in file.read(1024):
            raise ValidationError({"file": "The file is damaged, or it is not of the type in its name."})
    else:
        folder = "xl/" if extension == "xlsx" else "word/"
        try:
            file.seek(0)
            with ZipFile(file) as parts:
                good = "[Content_Types].xml" in parts.namelist() and any(n.startswith(folder) for n in parts.namelist())
        except BadZipFile:
            good = False
        if not good:
            raise ValidationError({"file": "The file is damaged, or it is not of the type in its name."})
    file.seek(0)


@transaction.atomic
def attach(user, record, file, note=""):
    check_file(file)
    # Two files at the same moment count one after the other.
    type(record).objects.select_for_update().get(pk=record.pk)
    if of(record).count() >= MAX_FILES:
        raise ValidationError({"file": f"A record holds at most {MAX_FILES} files."})
    return Attachment.objects.create(
        content_type=ContentType.objects.get_for_model(record),
        object_id=str(record.pk),
        file=file,
        name=os.path.basename(file.name)[:255],
        note=note,
        created_by=user,
    )


def may_delete(user, attachment):
    """Whoever added it, or the company admin."""
    return attachment.created_by_id == user.pk or has_erp_action_permission(user, "core.company.edit")


@receiver(post_delete)
def _delete_files_of(sender, instance, **kwargs):
    """A deleted draft leaves no files behind. The file on the disk goes with its row (apps/core/signals.py)."""
    if sender._meta.label_lower in _KIND_OF:
        for attachment in of(instance):
            attachment.delete()
