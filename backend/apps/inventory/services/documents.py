"""Stock documents a person writes: a receipt, an issue, a transfer. The stock of invoices is posted by the invoices."""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.accounting.models import Account
from apps.accounting.services.entries import Line, journal, reverse_entry, write_entry
from apps.accounting.services.system_accounts import system_account
from apps.core.services.locks import lock_by_id
from apps.inventory.models import StockTransaction
from apps.inventory.services import lots
from apps.inventory.services.stock_service import StockService
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice

CENT = Decimal("0.01")
OPPOSITE = {"IN": "OUT", "OUT": "IN", "TRANSFER": "TRANSFER"}


@transaction.atomic
def post(pk, user):
    document = _locked(pk)
    StockService.post_transaction(document, user=user)
    if document.company.post_stock_entries:
        _write_entry(document)
    return document


def _write_entry(document):
    """What came in or went out changes the value of the stock. A transfer keeps it."""
    if document.transaction_type == "TRANSFER":
        return
    value = Decimal("0.00")
    for item in document.items.select_related("product"):
        cost = item.unit_cost if document.transaction_type == "IN" and item.unit_cost else item.product.average_cost
        value += (item.quantity * cost).quantize(CENT)
    if not value:
        return
    company = document.company
    if document.reason == StockTransaction.Reason.OPENING:
        other = Account.objects.get(company=company, code="3001", is_deleted=False)
    else:
        other = system_account(company, "stock_differences")
    stock = Account.objects.get(company=company, code="1004", is_deleted=False)
    change = value if document.transaction_type == "IN" else -value
    about = document.notes or f"Stock document {document.code}"
    document.journal_entry = write_entry(
        company=company,
        branch=document.source_warehouse.branch,
        journal=journal(company, "GEN"),
        date=document.date,
        reference=document.code,
        notes=about,
        lines=[Line(stock, change, about), Line(other, -change, about)],
    )
    document.save(update_fields=["journal_entry", "updated_at"])


@transaction.atomic
def cancel(pk, user, reason):
    """Takes a posted document back with the opposite one, dated today. Both stay in the history."""
    document = _locked(pk)
    refusal = why_not_cancel(document)
    if refusal:
        raise ValueError(refusal)
    moved = document.transaction_type == "TRANSFER"
    reversal = StockTransaction.objects.create(
        company=document.company,
        transaction_type=OPPOSITE[document.transaction_type],
        source_warehouse=document.destination_warehouse if moved else document.source_warehouse,
        destination_warehouse=document.source_warehouse if moved else None,
        date=timezone.localdate(),
        reference=f"REV-{document.code}",
        notes=reason or f"Reversal of {document.code}",
        reversal_of=document,
    )
    for item in document.items.select_related("product"):
        StockService.create_movement(reversal, item.product, item.quantity, item.unit_cost, lots=lots.moved(item))
    StockService.post_transaction(reversal, user=user, as_it_was=True)
    if document.journal_entry:
        reversal.journal_entry = reverse_entry(
            document.journal_entry, reference=reversal.reference, notes=reversal.notes
        )
        reversal.save(update_fields=["journal_entry", "updated_at"])
    return reversal


def why_not_cancel(document):
    """The reason a document cannot be cancelled by itself, or None."""
    if document.status != "posted":
        return "Only posted stock documents can be cancelled."
    if document.reversal_of_id:
        return "This document is itself a reversal."
    if hasattr(document, "reversed_by"):
        return "This stock document is already cancelled."
    if hasattr(document, "count_surplus") or hasattr(document, "count_shortage"):
        return "This document belongs to a stock count. Correct it with a new count."
    if hasattr(document, "invoice_return"):
        return "This document belongs to a return, and a posted return is final."
    number = (document.reference or "").removeprefix("REV-")
    for invoice in (SalesInvoice, PurchaseInvoice):
        same = {"company": document.company, "warehouse": document.source_warehouse, "invoice_number": number}
        if number and invoice.objects.filter(**same).exclude(status="draft").exists():
            return "This document belongs to an invoice. Cancel the invoice instead."
    return None


def _locked(pk):
    return lock_by_id(StockTransaction, pk)
