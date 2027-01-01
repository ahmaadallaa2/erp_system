"""Bringing in products, partners and opening stock from Excel: every row is checked first, then all are saved or none."""

import re
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction

from apps.core.api.lists import fold
from apps.core.models import Sequence
from apps.core.services.locks import lock
from apps.inventory.api.serializers.master_data import ProductSerializer
from apps.inventory.models import Category, Product, StockMovement, StockTransaction, Unit
from apps.partners.api.serializers import PartnerSerializer
from apps.partners.models import Partner
from apps.users.roles import has_erp_action_permission

from .columns import COLUMNS
from .workbook import CellError, read, value_of

MAX_ERRORS = 200
NEEDS = {
    "products": "inventory.product.create",
    "partners": "partners.partner.create",
    "stock": "inventory.stock_transaction.create",
}


class Importer:
    """One file. A subclass turns a row of values into a serializer or a line, and saves them."""

    kind = ""

    def __init__(self, request, upload, **options):
        self.request, self.user, self.company = request, request.user, request.user.company
        self.options = options
        self.columns = {c.key: c for c in COLUMNS[self.kind]}
        self.sheet = read(upload, COLUMNS[self.kind])
        self.errors, self.ready = [], []
        self.new = self.updated = 0
        self.document = None

    def run(self, save):
        self.prepare()
        for number, cells in self.sheet.rows:
            values, wrong = self._values(number, cells)
            # A row goes on being checked, so that all its mistakes are named at once.
            self.check(number, values, wrong)
        saved = save and not self.errors
        if saved:
            with transaction.atomic():
                self.save()
        return {
            "kind": self.kind,
            "total": len(self.sheet.rows),
            "new": self.new,
            "updated": self.updated,
            "error_count": len(self.errors),
            "errors": self.errors[:MAX_ERRORS],
            "ignored_columns": self.sheet.ignored,
            "new_categories": self.new_categories(),
            "saved": saved,
            "document": self.document,
        }

    def _values(self, number, cells):
        values, wrong = {}, set()
        for key, cell in cells.items():
            try:
                value = value_of(cell, self.columns[key])
            except CellError as exc:
                self.refuse(number, key, str(exc))
                wrong.add(key)
                continue
            if value is not None:
                values[key] = value
        return values, wrong

    def refuse(self, number, key, message):
        title = self.sheet.titles.get(key) or (self.columns[key].ar if key in self.columns else "")
        self.errors.append({"row": number, "column": title, "message": str(message)})

    def new_categories(self):
        return []

    def prepare(self): ...

    def check(self, number, values, wrong):
        """`wrong`: the columns of this row that already have a mistake."""
        raise NotImplementedError

    def save(self):
        raise NotImplementedError


class RecordImporter(Importer):
    """Products and partners: a row with a known code changes that record, any other row makes a new one."""

    serializer_class = None
    model = None
    code_field = ""
    code_length = 50
    edit = ""

    def prepare(self):
        rows = self.model.objects.filter(company=self.company, is_deleted=False)
        self.by_code = {fold(getattr(row, self.code_field)): row for row in rows}
        self.by_name = {fold(row.name): row for row in self.by_code.values()}
        self.seen = {}
        self.may_edit = has_erp_action_permission(self.user, self.edit)

    def check(self, number, values, wrong):
        code = values.pop("code", "")
        existing = self.by_code.get(fold(code)) if code else None
        if not self._is_once(number, code, values):
            return
        if existing is None:
            for column in self.columns.values():
                if column.required and column.key not in values and column.key not in wrong:
                    self.refuse(number, column.key, "This field is required.")
                    return
            # Without a code, sending the same file twice would double everything.
            same = None if code else self.by_name.get(fold(values.get("name", "")))
            if same:
                self.refuse(number, "name", f"'{same.name}' is already here. To change it, write its code: {getattr(same, self.code_field)}")
                return
            if len(code) > self.code_length:
                self.refuse(number, "code", f"Ensure this field has no more than {self.code_length} characters.")
                return
        elif not self.may_edit:
            self.refuse(number, "code", "User does not have permission to change an existing record.")
            return
        data = self.data(number, values)
        if data is None:
            return
        serializer = self.serializer_class(
            existing, data=data, partial=existing is not None, context={"request": self.request}
        )
        if not serializer.is_valid():
            for key, messages in serializer.errors.items():
                if key in wrong:
                    continue
                for message in messages if isinstance(messages, list) else [messages]:
                    self.refuse(number, key, message)
            return
        if existing is None:
            self.new += 1
        else:
            self.updated += 1
        self.ready.append((number, code, existing, serializer))

    def _is_once(self, number, code, values):
        """The same code or name twice in one file is a mistake of copying."""
        for key, value in (("code", code), ("name", values.get("name", ""))):
            if not value:
                continue
            before = self.seen.setdefault((key, fold(value)), number)
            if before != number:
                self.refuse(number, key, f"The same value is in row {before}.")
                return False
        return True

    def data(self, number, values):
        return values

    def save(self):
        # In one order, so that two imports of the same records do not wait for each other.
        known = [(number, existing) for number, _, existing, _ in self.ready if existing is not None]
        for number, existing in sorted(known, key=lambda row: row[1].pk):
            try:
                lock(existing)
            except ValidationError as exc:
                raise ValidationError(f"Row {number}: this record was deleted meanwhile.") from exc
        # Codes from the file go in first, so that a code made for another row cannot be one of them.
        for number, code, existing, serializer in sorted(self.ready, key=lambda r: (not r[1], r[0])):
            try:
                with transaction.atomic():
                    if existing is not None:
                        serializer.save()
                        continue
                    if code:
                        self.keep_ahead(code, serializer.validated_data)
                    extra = {self.code_field: code} if code else {}
                    serializer.save(company=self.company, created_by=self.user, **extra)
            except ValidationError as exc:
                raise ValidationError(f"Row {number}: {' '.join(exc.messages)}") from exc

    def sequence(self, data):
        """The key, the prefix and the padding of the codes the system makes."""
        raise NotImplementedError

    def keep_ahead(self, code, data):
        """A code like PROD-000500 from the file: the system goes on after it."""
        key, prefix, padding = self.sequence(data)
        match = re.fullmatch(re.escape(prefix) + r"(\d{1,9})", code)
        if not match:
            return
        sequence, _ = Sequence.objects.select_for_update().get_or_create(
            key=key, defaults={"prefix": prefix, "padding": padding}
        )
        if sequence.current_value < int(match[1]):
            sequence.current_value = int(match[1])
            sequence.save(update_fields=["current_value"])


class ProductImporter(RecordImporter):
    kind = "products"
    model, serializer_class, code_field = Product, ProductSerializer, "sku"
    code_length = 100
    edit = "inventory.product.edit"

    def prepare(self):
        super().prepare()
        self.units = {}
        for unit in Unit.objects.filter(is_deleted=False, is_active=True):
            self.units[fold(unit.name)] = self.units[fold(unit.short_name)] = unit.pk
        rows = Category.objects.filter(company=self.company, is_deleted=False).order_by("-parent", "created_at")
        # The last one wins: a top-level category before one inside another.
        self.categories = {fold(c.name): c.pk for c in rows}
        self.missing = {}
        self.suppliers = {}
        for supplier in Partner.objects.filter(company=self.company, partner_type__in=("supplier", "both")).order_by("-created_at"):
            # The oldest of two with one name, as a person would find first. A code comes before a name.
            self.suppliers[fold(supplier.name)] = supplier.pk
        self.suppliers |= {fold(code): pk for code, pk in Partner.objects.filter(company=self.company, partner_type__in=("supplier", "both")).values_list("code", "pk")}

    def data(self, number, values):
        values = dict(values)
        if "unit" in values:
            unit = self.units.get(fold(values["unit"]))
            if unit is None:
                self.refuse(number, "unit", f"There is no unit '{values['unit']}'. Add it on the Units page first.")
                return None
            values["unit"] = unit
        if values.get("main_supplier"):
            supplier = self.suppliers.get(fold(values["main_supplier"]))
            if supplier is None:
                self.refuse(number, "main_supplier", f"There is no supplier '{values['main_supplier']}'.")
                return None
            values["main_supplier"] = supplier
        name = values.pop("category", None)
        if name:
            if len(name) > Category._meta.get_field("name").max_length:
                self.refuse(number, "category", "This name is too long.")
                return None
            if fold(name) in self.categories:
                values["category"] = self.categories[fold(name)]
            else:
                if not has_erp_action_permission(self.user, "inventory.category.create"):
                    self.refuse(number, "category", f"There is no category '{name}'.")
                    return None
                self.missing.setdefault(fold(name), name)
                self.waiting[number] = fold(name)
        return values

    @property
    def waiting(self):
        return self.__dict__.setdefault("_waiting", {})

    def new_categories(self):
        return sorted(self.missing.values())

    def save(self):
        made = {
            key: Category.objects.create(company=self.company, name=name, created_by=self.user)
            for key, name in self.missing.items()
        }
        for number, _, _, serializer in self.ready:
            if number in self.waiting:
                serializer.validated_data["category"] = made[self.waiting[number]]
        super().save()

    def sequence(self, data):
        return f"product_sku_comp_{self.company.pk}", "PROD-", 6


class PartnerImporter(RecordImporter):
    kind = "partners"
    model, serializer_class, code_field = Partner, PartnerSerializer, "code"
    edit = "partners.partner.edit"

    def sequence(self, data):
        return {
            "customer": (f"customer_code_comp_{self.company.pk}", "CUST-", 5),
            "supplier": (f"supplier_code_comp_{self.company.pk}", "SUP-", 5),
            "both": (f"partner_code_both_comp_{self.company.pk}", "PRT-", 5),
        }[data["partner_type"]]


class StockImporter(Importer):
    """Opening stock becomes a draft receipt, which is reviewed and posted like any other."""

    kind = "stock"

    def prepare(self):
        if not self.options.get("warehouse"):
            raise ValidationError({"warehouse": "Choose the warehouse that holds the stock."})
        products = Product.objects.filter(company=self.company, is_deleted=False)
        self.by_code = {fold(p.sku): p for p in products}
        self.by_name = {}
        for product in products:
            self.by_name.setdefault(fold(product.name), []).append(product)
        self.seen = {}

    def check(self, number, values, wrong):
        product = self._product(number, values)
        if product is None:
            return
        if product.product_type == "service":
            return self.refuse(number, "code", f"'{product.name}' is a service, and has no stock.")
        before = self.seen.setdefault(product.pk, number)
        if before != number:
            return self.refuse(number, "code", f"The same value is in row {before}.")
        if "quantity" in wrong:
            return None
        if Decimal(values.get("quantity", "0")) <= 0:
            return self.refuse(number, "quantity", "Quantity must be greater than zero.")
        self.new += 1
        cost = Decimal(values["unit_cost"]) if "unit_cost" in values else product.average_cost or product.cost_price
        self.ready.append((product, Decimal(values["quantity"]), cost))

    def _product(self, number, values):
        if "code" in values:
            product = self.by_code.get(fold(values["code"]))
            if product is None:
                self.refuse(number, "code", f"There is no product with the code '{values['code']}'.")
            return product
        if "name" not in values:
            self.refuse(number, "code", "This field is required.")
            return None
        same = self.by_name.get(fold(values["name"]), [])
        if len(same) != 1:
            text = f"More than one product is named '{values['name']}'. Write the code." if same else f"There is no product named '{values['name']}'."
            self.refuse(number, "name", text)
            return None
        return same[0]

    def save(self):
        document = StockTransaction.objects.create(
            company=self.company,
            transaction_type="IN",
            source_warehouse=self.options["warehouse"],
            date=self.options["date"],
            reason=StockTransaction.Reason.OPENING,
            notes="Imported from Excel",
            created_by=self.user,
        )
        StockMovement.objects.bulk_create(
            StockMovement(transaction=document, product=product, quantity=quantity, unit_cost=cost, created_by=self.user)
            for product, quantity, cost in self.ready
        )
        self.document = {"id": str(document.pk), "code": document.code}


IMPORTERS = {importer.kind: importer for importer in (ProductImporter, PartnerImporter, StockImporter)}
