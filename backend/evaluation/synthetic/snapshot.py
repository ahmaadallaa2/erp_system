"""Canonical snapshots and the dataset fingerprint (spec §13.4, §14.5, FR-27).

Two databases generated with the same inputs have different UUIDs, creation
times and password hashes, but must hold the same business data. Each table is
exported as CSV in a canonical form:

- primary keys are dropped and every foreign key (and the generic invoice
  reference of a payment allocation) is replaced by the natural key of the row
  it points to (company name, branch code, SKU, partner code, invoice number…);
- columns that are not business data or not reproducible are dropped:
  ``created_at``, ``updated_at``, ``password``, ``last_login``, ``date_joined``
  (a model default bound at import, so outside the simulated clock);
- values are written canonically (decimals with the column's scale, dates and
  datetimes in ISO 8601 UTC, booleans as 1/0, NULL as an empty field);
- rows are sorted.

The fingerprint is the SHA-256 of the per-table hashes in a fixed order.
``AuditLog``, ``Sequence``, ``SystemSetting``, ``Attachment`` and the role
groups are not part of it.
"""

import csv
import gzip
import hashlib
import io
from datetime import date, datetime, timezone as dt_timezone
from decimal import Decimal
from pathlib import Path

from django.contrib.contenttypes.models import ContentType
from django.db import models

from apps.accounting.models import Account, Journal, JournalEntry, JournalItem, Payment, PaymentAllocation
from apps.core.models.company import Branch, Company
from apps.core.models.fisical_year import FiscalYear
from apps.inventory.models import Category, Product, StockBalance, StockMovement, StockTransaction, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User

EXCLUDED_FIELDS = {"id", "created_at", "updated_at", "password", "last_login", "date_joined"}

# Columns the ERP got after wethaq-syn-v1 was frozen (ADR-0007). The generator leaves them at their default, and the
# fingerprint does not cover them: with them, the frozen database would no longer match its own manifest.
IN_UNIT = ("unit", "unit_factor", "entered_quantity")
ADDED_LATER = {
    Account: {"system_role", "requires_cost_center"},
    Company: {
        "enforce_credit_limit", "books_closed_until", "post_stock_entries", "vat_registered", "vat_rate", "currency",
        "lock_prices", "expiry_notice_days",
    },
    JournalEntry: {"is_manual", "reversal_of"},
    Partner: {
        "payment_days", "street", "building_number", "district", "postal_code", "sales_rep", "price_level",
        "category", "sales_stopped", "sales_stopped_reason",
    },
    JournalItem: {"cost_center"},
    Payment: {"is_refund", "sales_rep", "cost_center"},
    Product: {
        "tax_category", "tax_reason", "minimum_price", "maximum_stock", "part_number", "brand", "origin_country", "size", "color",
        "main_supplier", "tracking", "tracked_on",
    },
    StockMovement: {*IN_UNIT, "lots"},
    PurchaseInvoice: {"due_date", "discount_amount", "tax_amount", "has_vat", "returned_amount", "returned_tax", "cost_center"},
    PurchaseInvoiceItem: {
        "discount_percent", "discount_share", "tax_category", "tax_rate", "returned_quantity", "returned_net",
        *IN_UNIT, "entered_price", "lots",
    },
    SalesInvoice: {"due_date", "discount_amount", "tax_amount", "returned_amount", "returned_tax", "sales_rep", "cost_center"},
    SalesInvoiceItem: {
        "discount_percent", "discount_share", "tax_category", "tax_rate", "returned_quantity", "returned_net",
        *IN_UNIT, "entered_price", "lots",
    },
    StockTransaction: {"reason", "reversal_of", "sales_invoice", "purchase_invoice"},
}

# Fixed order: it is part of the fingerprint definition.
TABLES = [
    ("companies", Company),
    ("branches", Branch),
    ("fiscal_years", FiscalYear),
    ("users", User),
    ("accounts", Account),
    ("journals", Journal),
    ("units", Unit),
    ("categories", Category),
    ("products", Product),
    ("warehouses", Warehouse),
    ("partners", Partner),
    ("stock_balances", StockBalance),
    ("stock_transactions", StockTransaction),
    ("stock_movements", StockMovement),
    ("sales_invoices", SalesInvoice),
    ("sales_invoice_items", SalesInvoiceItem),
    ("purchase_invoices", PurchaseInvoice),
    ("purchase_invoice_items", PurchaseInvoiceItem),
    ("payments", Payment),
    ("payment_allocations", PaymentAllocation),
    ("journal_entries", JournalEntry),
    ("journal_items", JournalItem),
]


def _rows(model, *fields):
    return model._base_manager.values_list("pk", *fields)


class NaturalKeys:
    """pk -> natural key (a string) for every model that is referenced."""

    def __init__(self):
        self.keys: dict[type, dict] = {}
        company = {pk: name for pk, name in _rows(Company, "name")}
        self.keys[Company] = company
        branch = {pk: f"{company[c]}/{code}" for pk, c, code in _rows(Branch, "company_id", "code")}
        self.keys[Branch] = branch
        self.keys[User] = {pk: email for pk, email in _rows(User, "email")}
        self.keys[Unit] = {pk: short for pk, short in _rows(Unit, "short_name")}

        def by_company_code(model, field="code"):
            return {pk: f"{company[c]}/{code}" for pk, c, code in _rows(model, "company_id", field)}

        for model in (Account, Journal, Partner, Warehouse, StockTransaction):
            self.keys[model] = by_company_code(model)
        self.keys[Product] = by_company_code(Product, "sku")
        self.keys[JournalEntry] = by_company_code(JournalEntry, "entry_number")
        self.keys[FiscalYear] = by_company_code(FiscalYear, "name")
        for model, field in ((SalesInvoice, "invoice_number"), (PurchaseInvoice, "invoice_number"), (Payment, "voucher_number")):
            self.keys[model] = {pk: f"{branch[b]}/{num}" for pk, b, num in _rows(model, "branch_id", field)}

        cats = {pk: (c, name, parent) for pk, c, name, parent in _rows(Category, "company_id", "name", "parent_id")}

        def cat_key(pk):
            c, name, parent = cats[pk]
            return f"{cat_key(parent)}/{name}" if parent else f"{company[c]}/{name}"

        self.keys[Category] = {pk: cat_key(pk) for pk in cats}
        self.content_types = {ct.pk: f"{ct.app_label}.{ct.model}" for ct in ContentType.objects.all()}
        self.by_content_type = {
            f"{m._meta.app_label}.{m._meta.model_name}": self.keys[m] for m in (SalesInvoice, PurchaseInvoice)
        }

    def of(self, model, pk):
        if pk is None:
            return ""
        return self.keys[model][pk]


def _fmt(field, value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, Decimal):
        places = getattr(field, "decimal_places", None)
        return f"{value:.{places}f}" if places is not None else str(value)
    if isinstance(value, datetime):
        return value.astimezone(dt_timezone.utc).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _columns(model):
    left_out = EXCLUDED_FIELDS | ADDED_LATER.get(model, set())
    return [f for f in model._meta.concrete_fields if f.name not in left_out]


def table_rows(model, nk: NaturalKeys) -> tuple[list[str], list[list[str]]]:
    fields = _columns(model)
    header = [f.name for f in fields]
    out = []
    generic = model is PaymentAllocation
    for values in model._base_manager.values_list(*[f.attname for f in fields]):
        row = []
        record = dict(zip(header, values))
        for f, value in zip(fields, values):
            if f.is_relation:
                if f.related_model is ContentType:
                    row.append(nk.content_types.get(value, "") if value is not None else "")
                else:
                    row.append(nk.of(f.related_model, value))
            elif generic and f.name == "invoice_object_id":
                ct = nk.content_types[record["invoice_content_type"]]
                row.append(nk.by_content_type[ct][value])
            elif isinstance(f, models.UUIDField):
                raise ValueError(f"{model.__name__}.{f.name}: a UUID cannot be part of a snapshot")
            else:
                row.append(_fmt(f, value))
        out.append(row)
    out.sort()
    return header, out


def _csv_bytes(header, rows) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(header)
    writer.writerows(rows)
    return buffer.getvalue().encode("utf-8")


def build_snapshots() -> dict[str, dict]:
    """Return {table: {"header", "rows", "bytes", "sha256"}} in the fixed order."""
    nk = NaturalKeys()
    result = {}
    for name, model in TABLES:
        header, rows = table_rows(model, nk)
        data = _csv_bytes(header, rows)
        result[name] = {"header": header, "rows": rows, "bytes": data, "sha256": hashlib.sha256(data).hexdigest()}
    return result


def fingerprint(snapshots: dict[str, dict]) -> str:
    lines = "".join(f"{name} {snapshots[name]['sha256']}\n" for name, _ in TABLES)
    return hashlib.sha256(lines.encode("ascii")).hexdigest()


def write_snapshots(snapshots: dict[str, dict], directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for name, snap in snapshots.items():
        # mtime=0 keeps the .gz byte-identical between runs.
        with open(directory / f"{name}.csv.gz", "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as gz:
            gz.write(snap["bytes"])


def read_snapshot(directory: Path, name: str) -> list[dict]:
    with gzip.open(directory / f"{name}.csv.gz", "rt", encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))
