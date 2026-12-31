"""Who changed what: the audit log as people read it. Rules and reasons: ADR-0017."""

from dataclasses import dataclass, field
from datetime import timedelta

from django.apps import apps
from django.contrib.contenttypes.models import ContentType
from django.db import models
from django.db.models import Exists, OuterRef, Q
from django.db.models.functions import Cast

from apps.core.models import AuditLog

BATCH = 100
"""Rows of the log that are read for one part of the list."""
SAME_STEP = timedelta(minutes=10)
"""Changes of one person to one record within this time are one line: a document is saved in several calls."""

# kind: (model, the field that names a record)
KINDS = {
    "sales_invoice": ("sales.SalesInvoice", "invoice_number"),
    "purchase_invoice": ("purchases.PurchaseInvoice", "invoice_number"),
    "return": ("returns.InvoiceReturn", "number"),
    "order": ("orders.Order", "number"),
    "payment": ("accounting.Payment", "voucher_number"),
    "expense": ("accounting.Expense", "number"),
    "journal_entry": ("accounting.JournalEntry", "entry_number"),
    "stock_transaction": ("inventory.StockTransaction", "code"),
    "stock_count": ("inventory.StockCount", "number"),
    "transfer_request": ("inventory.TransferRequest", "number"),
    "partner": ("partners.Partner", "name"),
    "sales_rep": ("sales.SalesRep", "name"),
    "sales_target": ("sales.SalesTarget", "month"),
    "price_level": ("sales.PriceLevel", "name"),
    "product_price": ("sales.ProductPrice", "label"),
    "customer_price": ("sales.CustomerPrice", "label"),
    "product_unit": ("inventory.ProductUnit", "label"),
    "partner_category": ("partners.PartnerCategory", "name"),
    "cost_center": ("accounting.CostCenter", "name"),
    "delivery_place": ("partners.DeliveryPlace", "name"),
    "product_attribute": ("inventory.ProductAttribute", "name"),
    "product": ("inventory.Product", "name"),
    "warehouse": ("inventory.Warehouse", "name"),
    "category": ("inventory.Category", "name"),
    "account": ("accounting.Account", "name"),
    "company": ("core.Company", "name"),
    "branch": ("core.Branch", "name"),
    "fiscal_year": ("core.FiscalYear", "name"),
    "numbering": ("core.Sequence", "prefix"),
    "user": ("users.User", "full_name"),
    "owner": ("owners.Owner", "name"),
    "owner_movement": ("owners.Movement", "number"),
    "distribution": ("owners.Distribution", "number"),
    "employee": ("payroll.Employee", "name"),
    "salary": ("payroll.Salary", "effective_from"),
    "advance": ("payroll.Advance", "number"),
    "payroll": ("payroll.PayrollRun", "number"),
}

# The goods of an invoice or a return, which the system moves.
OF_AN_INVOICE = r"^(SINV|PINV|CN|DN|REV)-"

# Before the name of a detail that a company gave to its products. A field has no colon.
DETAIL = "detail:"

# Written by the system beside the real change, or without a meaning for a reader.
HIDDEN = {
    "id", "company_id", "created_at", "updated_at", "created_by_id", "updated_by_id", "is_deleted", "deleted_at",
    "deleted_by_id", "journal_entry_id", "average_cost", "current_balance", "post_attempts", "stock_transaction_id",
    "payment_entry_id", "last_login", "date_joined", "label",
}  # fmt: skip


def _hidden(name):
    """`approved_by` and `approved_at` only repeat the person and the time of the line."""
    return name in HIDDEN or name.endswith(("_by_id", "_at"))


def types():
    """{content type id: kind}."""
    return {ContentType.objects.get_for_model(apps.get_model(model)).pk: kind for kind, (model, _) in KINDS.items()}


def rows_of(company, *, kinds=None):
    """The log of a company, without what the system writes by itself when a document is posted."""
    wanted = {pk: kind for pk, kind in types().items() if not kinds or kind in kinds}
    by_kind = {kind: pk for pk, kind in wanted.items()}
    rows = AuditLog.objects.filter(company=company, content_type__in=wanted)

    def its(model, **filters):
        text = apps.get_model(model).objects.filter(**filters).annotate(text=Cast("pk", models.CharField()))
        return Exists(text.filter(text=OuterRef("object_id")))

    if "journal_entry" in by_kind:
        rows = rows.exclude(Q(content_type=by_kind["journal_entry"]) & its("accounting.JournalEntry", is_manual=False))
    if "stock_transaction" in by_kind:
        rows = rows.exclude(
            Q(content_type=by_kind["stock_transaction"])
            & its("inventory.StockTransaction", reference__regex=OF_AN_INVOICE)
        )
    if "product" in by_kind:
        # Every purchase changes the average cost.
        rows = rows.exclude(content_type=by_kind["product"], action="update", changes__has_key="average_cost")
    return rows


def rows_of_record(record):
    """The log of one record, also from before the log knew companies and people."""
    content_type = ContentType.objects.get_for_model(record)
    return AuditLog.objects.filter(content_type=content_type, object_id=str(record.pk))


@dataclass
class Step:
    """What one person did to one record at one time."""

    id: int
    at: object
    until: object
    user: object
    action: str
    kind: str
    object_id: str
    changes: dict | list = field(default_factory=dict)
    """{field: old and new} while the rows are read, then a list that a page can show."""
    label: str = ""
    exists: bool = False


def read(rows, before=None):
    """
    (steps, the cursor of the next part or None), newest first. `before` is the cursor. The rows of one step are merged,
    so a part has at most BATCH steps, and often fewer.
    """
    if before:
        rows = rows.filter(pk__lt=before)
    batch = list(rows.select_related("user").order_by("-pk")[: BATCH + 1])
    more = len(batch) > BATCH
    batch = batch[:BATCH]
    kinds, steps, open_steps = types(), [], {}
    for row in batch:
        key = (row.user_id, row.content_type_id, row.object_id)
        changes = {name: value for name, value in (row.changes or {}).items() if not _hidden(name)}
        step = open_steps.get(key)
        if step and step.at - row.timestamp <= SAME_STEP and "delete" not in (step.action, row.action):
            # Older than what is there: its first value is the first one, and creating is the bigger news.
            step.at = row.timestamp
            step.action = row.action if row.action == "create" else step.action
            for name, value in changes.items():
                later = step.changes.get(name, value)
                new = later.get("new")
                if later is not value and value.get("old") is None and later.get("old") is None and value.get("new"):
                    # Neither took the place of the other: two lists of numbers that were written one after the other.
                    new = f"{value['new']}; {new}"
                step.changes[name] = {"old": value.get("old"), "new": new}
            continue
        if row.action == "update" and not changes:
            continue
        step = Step(row.pk, row.timestamp, row.timestamp, row.user, row.action, kinds.get(row.content_type_id, ""), row.object_id, changes)
        open_steps[key] = step
        steps.append(step)
    _name_records(steps)
    _name_values(steps)
    return steps, (batch[-1].pk if more else None)


def _name_records(steps):
    for kind in {step.kind for step in steps if step.kind}:
        model, name = KINDS[kind]
        model = apps.get_model(model)
        manager = getattr(model, "all_objects", model.objects)
        mine = [step for step in steps if step.kind == kind]
        rows = manager.select_related(*getattr(model, "LABEL_FROM", ())).filter(pk__in={step.object_id for step in mine})
        found = {str(row.pk): row for row in rows}
        for step in mine:
            record = found.get(step.object_id)
            if record is not None:
                step.exists = not getattr(record, "is_deleted", False)
                step.label = str(getattr(record, name) or record)
                if kind == "salary":
                    step.label = f"{record.employee.name}, {record.effective_from:%Y-%m}"
            else:
                # A deleted draft: the log still knows its number from the day it was written.
                step.label = _label_from_log(step, name)


def _label_from_log(step, name):
    first = AuditLog.objects.filter(object_id=step.object_id, changes__has_key=name).order_by("-pk").first()
    return str(first.changes[name].get("new") or "") if first else ""


def _name_values(steps):
    """Ids become names, and codes of a status become their words."""
    wanted = {}
    plans = []
    for step in steps:
        model = apps.get_model(KINDS[step.kind][0]) if step.kind else None
        by_attname = {f.attname: f for f in model._meta.fields} if model else {}
        described = []
        # A new record is told by its name: its first values are on its page.
        for name, value in ({} if step.action == "create" else step.changes).items():
            f = by_attname.get(name)
            row = {"field": name.removesuffix("_id"), "label": str(f.verbose_name) if f else name.removeprefix(DETAIL), "old": _clean(value.get("old")), "new": _clean(value.get("new"))}
            if row["old"] == row["new"] and name != "password":
                continue
            if f is not None and f.is_relation:
                target = f.related_model
                for side in ("old", "new"):
                    if row[side]:
                        wanted.setdefault(target, set()).add(row[side])
                plans.append((row, target))
            described.append(row)
        step.changes = described
    names = {}
    for target, ids in wanted.items():
        manager = getattr(target, "all_objects", target._default_manager)
        names[target] = {str(row.pk): getattr(row, "full_name", None) or getattr(row, "name", None) or str(row) for row in manager.filter(pk__in=ids)}
    for row, target in plans:
        for side in ("old", "new"):
            row[side] = names.get(target, {}).get(row[side], "") if row[side] else row[side]


def _clean(value):
    return None if value in (None, "", "None") else str(value)
