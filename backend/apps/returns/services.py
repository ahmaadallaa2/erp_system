"""Returning goods of a posted invoice. A return is written as a draft, and posting it changes stock, books and dues."""

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.accounting.models import Account
from apps.accounting.services.accounting_service import AccountingService
from apps.accounting.services.entries import Line, write_entry
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.accounting.services.system_accounts import system_account
from apps.core.api.exceptions import Conflict
from apps.core.models.pricing import ZERO, cents
from apps.core.services.locks import lock_by_id
from apps.inventory.models import StockMovement, StockTransaction
from apps.inventory.services import lots
from apps.inventory.services.stock_service import StockService
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice

from .models import InvoiceReturn, InvoiceReturnLine

SALES = InvoiceReturn.Kind.SALES
INVOICES = {SALES: SalesInvoice, InvoiceReturn.Kind.PURCHASES: PurchaseInvoice}
FIELD = {SALES: "sales_invoice", InvoiceReturn.Kind.PURCHASES: "purchase_invoice"}


def left_to_return(item) -> Decimal:
    return item.quantity - item.returned_quantity


def value_of(item, quantity) -> Decimal:
    """
    What this quantity of the line was sold for, without VAT. The value of everything returned so far is worked out
    each time, so many small returns add up to the line exactly.
    """
    returned = item.returned_quantity + quantity
    return cents(item.line_total * returned / item.quantity) - item.returned_net


@transaction.atomic
def write(user, *, kind, invoice, date, reason, quantities, named=None, warehouse=None, existing=None):
    """Saves a draft: {invoice item: quantity}, and {invoice item: serial numbers or batches}. Written whole each time."""
    if existing:
        draft = _draft(existing)
        draft.lines.all().delete()
    else:
        draft = InvoiceReturn(company=user.company, branch=invoice.branch, kind=kind, created_by=user)
        setattr(draft, FIELD[kind], invoice)
        # The rep who made the sale answers for what comes back.
        draft.sales_rep = invoice.sales_rep if kind == SALES else None
    draft.date, draft.reason, draft.warehouse = date, reason, warehouse
    _check_invoice(draft.invoice)
    if date < _day(draft.invoice):
        raise ValidationError({"date": "The return is before the date of the invoice."})
    draft.save()

    lines = []
    for item, quantity in quantities.items():
        if quantity > left_to_return(item):
            raise ValidationError(
                {"lines": f"Only {left_to_return(item)} of '{item.product.name}' can still be returned."}
            )
        lines.append(
            InvoiceReturnLine(
                invoice_return=draft,
                product=item.product,
                quantity=quantity,
                lots=(named or {}).get(item, []),
                net_amount=value_of(item, quantity),
                tax_category=item.tax_category,
                tax_rate=item.tax_rate,
                **{"sales_item" if kind == SALES else "purchase_item": item},
            )
        )
    InvoiceReturnLine.objects.bulk_create(lines)
    _work_out(draft, lines)
    draft.save()
    return draft


def _work_out(draft, lines):
    net = sum((line.net_amount for line in lines), ZERO)
    draft.tax_amount = ZERO
    draft.tax_amount = sum((row["tax"] for row in _plain_tax(draft, lines)), ZERO)
    invoice = draft.invoice
    returned = {line.item.pk: line.quantity for line in lines}
    items = invoice.items.model.objects.filter(invoice=invoice)
    if all(item.returned_quantity + returned.get(item.pk, ZERO) == item.quantity for item in items):
        goods_tax = sum((row["tax"] for row in _tax_of_goods(invoice, items)), ZERO)
        draft.tax_amount = goods_tax - invoice.returned_tax
    draft.total_amount = net + draft.tax_amount


def _plain_tax(draft, lines):
    draft.tax_amount = ZERO
    groups = {}
    for line in lines:
        if line.tax_rate:
            groups[line.tax_rate] = groups.get(line.tax_rate, ZERO) + line.net_amount
    return [{"tax": cents(taxable * rate / 100)} for rate, taxable in groups.items()]


def _tax_of_goods(invoice, items):
    """The VAT of the lines alone: shipping and clearance of a purchase are not returned with the goods."""
    groups = {}
    for item in items:
        if item.tax_rate:
            groups[item.tax_rate] = groups.get(item.tax_rate, ZERO) + item.line_total
    return [{"tax": cents(taxable * rate / 100)} for rate, taxable in groups.items()]


@transaction.atomic
def post(pk, user):
    document = _draft(pk)
    invoice = lock_by_id(INVOICES[document.kind], document.invoice.pk)
    _check_invoice(invoice)
    lines = list(document.lines.select_related("product", "sales_item", "purchase_item"))
    if not lines:
        raise ValidationError("Cannot post an empty return.")
    for line in lines:
        # Another return may have been posted since this one was written.
        if line.quantity > left_to_return(line.item):
            raise ValidationError(
                f"Only {left_to_return(line.item)} of '{line.product.name}' can still be returned."
            )
        line.net_amount = value_of(line.item, line.quantity)
        line.save(update_fields=["net_amount"])
    setattr(document, FIELD[document.kind], invoice)
    _work_out(document, lines)

    cost = _move_stock(document, lines, user)
    document.journal_entry = _write_entry(document, cost)
    for line in lines:
        item = line.item
        item.returned_quantity += line.quantity
        item.returned_net += line.net_amount
        type(item).objects.filter(pk=item.pk).update(
            returned_quantity=item.returned_quantity, returned_net=item.returned_net
        )
    invoice.returned_amount += document.total_amount
    invoice.returned_tax += document.tax_amount
    invoice.save(update_fields=["returned_amount", "returned_tax", "updated_at"])
    # An invoice that was already paid leaves the customer with money of theirs: the payment is free again.
    PaymentAllocationService.release_excess(invoice)

    document.status = InvoiceReturn.Status.POSTED
    document.posted_by = user
    document.posted_at = timezone.now()
    document.save()
    if document.kind == SALES:
        # A credit note goes to ZATCA like the invoice. Imported here because zatca reads the models of this app.
        from apps.zatca.services import issue

        issue(document)
    return document


def _move_stock(document, lines, user):
    """
    Moves the goods and returns what they cost. A sale comes back at the cost it left with; a purchase leaves at the
    average cost, like anything that leaves.
    """
    goods = [line for line in lines if line.product.product_type != "service"]
    if not goods or document.warehouse is None:
        return ZERO
    selling = document.kind == SALES
    original = _stock_document(document.invoice, selling)
    costs = dict(original.items.values_list("product", "unit_cost")) if selling and original else {}
    _check_lots(document, goods, original)
    movement = StockTransaction.objects.create(
        company=document.company,
        transaction_type="IN" if selling else "OUT",
        source_warehouse=document.warehouse,
        date=document.date,
        reference=document.number,
        notes=f"Return {document.number} of {document.invoice.invoice_number}",
    )
    value = ZERO
    for line in goods:
        cost = costs.get(line.product_id, line.product.average_cost) if selling else line.product.average_cost
        value += line.quantity * cost
        StockMovement.objects.create(
            transaction=movement, product=line.product, quantity=line.quantity, unit_cost=cost, lots=line.lots
        )
    StockService.post_transaction(movement, user=user)
    document.stock_transaction = movement
    return cents(value)


def _stock_document(invoice, selling):
    return StockTransaction.objects.filter(
        company=invoice.company,
        transaction_type="OUT" if selling else "IN",
        status="posted",
        reference=invoice.invoice_number,
        source_warehouse=invoice.warehouse,
    ).first()


def lots_left(invoice, selling) -> dict:
    """{product id: {number: quantity}} of the invoice that did not come back yet."""
    original = _stock_document(invoice, selling)
    left = lots.of_document(original) if original else {}
    earlier = InvoiceReturn.objects.filter(**{FIELD[SALES if selling else InvoiceReturn.Kind.PURCHASES]: invoice}, status="posted")
    for document in earlier.exclude(stock_transaction=None).select_related("stock_transaction"):
        for product, numbers in lots.of_document(document.stock_transaction).items():
            for number, quantity in numbers.items():
                if number in left.get(product, {}):
                    left[product][number] -= quantity
    return {product: {n: q for n, q in numbers.items() if q > 0} for product, numbers in left.items()}


def _check_lots(document, goods, original):
    """What was sold with a number comes back with the same one."""
    if original is None or not any(lots.is_tracked(line.product) for line in goods):
        return
    left = lots_left(document.invoice, document.kind == SALES)
    for line in goods:
        numbers = left.get(line.product_id)
        if numbers is None:
            continue
        named = {entry["number"]: Decimal(entry["quantity"]) for entry in line.lots}
        for number, quantity in named.items():
            if quantity > numbers.get(number, ZERO):
                raise ValidationError(f"'{number}' of '{line.product.name}' is not on the invoice, or came back already.")
            numbers[number] -= quantity
        if sum(named.values(), ZERO) != line.quantity:
            raise ValidationError(f"Name the numbers of '{line.product.name}' that come back.")


def _write_entry(document, cost):
    company, about = document.company, f"Return {document.number} of {document.invoice.invoice_number}"

    def account(code):
        return Account.objects.get(company=company, code=code, is_deleted=False)

    if document.kind == SALES:
        journal = AccountingService._get_or_create_journal(company, "SAL", "دفتر المبيعات", "sale")
        lines = [
            Line(system_account(company, "sales_returns"), document.net_amount, about),
            Line(account("1003"), -document.total_amount, about, document.partner),
        ]
        if document.tax_amount:
            lines.append(Line(system_account(company, "vat_output"), document.tax_amount, about))
        if cost:
            lines += [Line(account("1004"), cost, about), Line(account("5001"), -cost, about)]
    else:
        journal = AccountingService._get_or_create_journal(company, "PUR", "دفتر المشتريات", "purchase")
        lines = [Line(account("2001"), document.total_amount, about, document.partner)]
        if document.tax_amount:
            lines.append(Line(system_account(company, "vat_input"), -document.tax_amount, about))
        if cost:
            lines.append(Line(account("1004"), -cost, about))
        # The supplier takes the goods back at their price; the stock held them at the average cost, with freight.
        difference = cost - document.net_amount
        if difference:
            lines.append(Line(system_account(company, "stock_differences"), difference, about))
    return write_entry(
        company=company,
        branch=document.branch,
        journal=journal,
        date=document.date,
        reference=document.number,
        notes=f"{about}: {document.reason}",
        lines=lines,
    )


@transaction.atomic
def delete(pk):
    _draft(pk).delete()


def _day(invoice):
    return invoice.date if isinstance(invoice, SalesInvoice) else invoice.invoice_date


def _check_invoice(invoice):
    if invoice.status != "posted":
        raise ValidationError("Only goods of a posted invoice can be returned.")


def _draft(pk):
    document = lock_by_id(InvoiceReturn, pk)
    if document.status != InvoiceReturn.Status.DRAFT:
        raise Conflict()
    return document
