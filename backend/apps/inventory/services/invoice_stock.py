"""The stock document of an invoice."""

from apps.inventory.models import StockTransaction


def stock_document(invoice):
    """What moved the goods of a posted invoice, or None."""
    link = "sales_invoice" if invoice._meta.model_name == "salesinvoice" else "purchase_invoice"
    rows = StockTransaction.objects.filter(
        company=invoice.company, transaction_type="OUT" if link == "sales_invoice" else "IN", status="posted", source_warehouse=invoice.warehouse
    ).order_by("-created_at")
    # Before the link there was only the number. Numbers repeat across branches; the warehouse belongs to one.
    older = rows.filter(sales_invoice=None, purchase_invoice=None, reference=invoice.invoice_number)
    return rows.filter(**{link: invoice}).first() or older.first()
