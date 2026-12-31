from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone

from apps.core.models.pricing import cents, check_discount
from apps.core.services.locks import lock
from apps.accounting.models import JournalEntry, JournalItem
from apps.accounting.services.accounting_service import AccountingService
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.inventory.models import StockTransaction
from apps.inventory.services import lots
from apps.inventory.services.stock_service import StockService


class PurchaseService:

    @staticmethod
    @transaction.atomic
    def post_invoice(invoice, user=None):
        """
        ترحيل فاتورة المشتريات:
        - إنشاء StockTransaction (IN)
        - إنشاء StockMovements
        - تحديث المخزون
        - تغيير حالة الفاتورة إلى posted
        """

        lock(invoice)
        if invoice.status != 'draft':
            raise ValueError("Only draft invoices can be posted.")

        items = list(invoice.items.select_related('product'))
        if not items:
            raise ValueError("Cannot post an empty invoice.")

        check_discount(invoice, items)
        # The cost of the goods is what is left after the VAT: the company gets the VAT back.
        cost = PurchaseService._calculate_invoice_total(items, invoice)
        invoice.tax_amount = sum((row["tax"] for row in invoice.tax_lines(items)), Decimal("0.00"))
        invoice.total_amount = cost + invoice.tax_amount
        invoice.save(update_fields=['total_amount', 'tax_amount', 'updated_at'])

        extra_cost = invoice.added_cost
        if extra_cost < Decimal("0.00"):
            raise ValueError("Shipping and clearance cannot be negative in total.")
        line_sum = sum((item.line_total or Decimal("0.00") for item in items), Decimal("0.00"))
        if extra_cost > Decimal("0.00") and line_sum <= Decimal("0.00"):
            raise ValueError("Shipping and clearance cannot be allocated: the invoice lines have no value.")

        # A stable order, never the random UUID (F-18): the largest line comes
        # last and takes the allocation remainder, so a cheap line cannot be
        # pushed to a negative unit cost.
        items.sort(key=PurchaseService._allocation_order)
        allocated_unit_costs = PurchaseService._allocated_unit_costs(items, cost)
        stock_value = PurchaseService._stock_value_from_allocated_costs(
            items,
            allocated_unit_costs,
        )

        # Two-decimal unit costs leave a rounding difference that is booked to
        # 5003 (F-05). It cannot exceed half a cent per unit (at least one per
        # line) plus half a cent for the total; anything larger is not rounding.
        rounding_difference = cost - stock_value
        rounding_limit = PurchaseService._rounding_limit(items)
        if abs(rounding_difference) > rounding_limit:
            raise ValueError(
                f"Landed-cost rounding difference {rounding_difference} exceeds the limit {rounding_limit}."
            )

        # =====================================
        # 1. إنشاء StockTransaction
        # =====================================
        stock_tx = StockTransaction.objects.create(
            company=invoice.company,
            transaction_type='IN',
            source_warehouse=invoice.warehouse,
            date=invoice.invoice_date,
            reference=invoice.invoice_number,
            notes=f"Purchase Invoice: {invoice.invoice_number}"
        )

        # =====================================
        # 2. إنشاء الحركات (Movements)
        # =====================================
        for item in items:
            StockService.create_movement(
                transaction_obj=stock_tx,
                product=item.product,
                quantity=item.quantity,
                unit_cost=allocated_unit_costs[item.id],
                note=f"From Purchase Invoice {invoice.invoice_number}",
                lots=item.lots,
            )

        # =====================================
        # 3. ترحيل الحركة (يحدث المخزون والتكلفة)
        # =====================================
        StockService.post_transaction(stock_tx, user=user)

        # =====================================
        # 4. تحديث حالة الفاتورة
        # =====================================
        journal_entry = AccountingService.create_purchase_invoice_entry(
            invoice,
            inventory_amount=stock_value,
        )
        invoice.journal_entry = journal_entry
        invoice.status = 'posted'
        invoice.posted_by = user
        invoice.posted_at = timezone.now()
        invoice.save(
            update_fields=[
                'journal_entry',
                'status',
                'posted_by',
                'posted_at',
                'updated_at',
            ]
        )

        return stock_tx

    @staticmethod
    def _calculate_invoice_total(items, invoice):
        total = sum(
            (item.line_total or Decimal("0.00"))
            for item in items
        )
        total += invoice.added_cost

        return Decimal(total).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    @staticmethod
    def _allocation_order(item):
        return (
            item.line_total or Decimal("0.00"),
            item.product.sku,
            item.quantity,
            item.unit_price,
        )

    @staticmethod
    def _rounding_limit(items):
        half_cents = sum((max(item.quantity, Decimal("1")) for item in items), Decimal("1"))
        # The difference is a whole number of cents, so the limit is rounded down.
        return (Decimal("0.005") * half_cents).quantize(Decimal("0.01"), rounding=ROUND_DOWN)

    @staticmethod
    def _allocated_unit_costs(items, invoice_total):
        line_total = sum(
            (item.line_total or Decimal("0.00"))
            for item in items
        )
        extra_cost = Decimal(invoice_total or Decimal("0.00")) - line_total

        if extra_cost <= Decimal("0.00") or line_total <= Decimal("0.00"):
            return {
                item.id: item.unit_price
                if item.line_total == item.gross_value
                else cents(item.line_total / item.quantity)  # a discounted line costs less than its price
                for item in items
            }

        allocated_costs = {}
        allocated_extra = Decimal("0.00")

        for index, item in enumerate(items):
            is_last = index == len(items) - 1
            if is_last:
                item_extra = extra_cost - allocated_extra
            else:
                item_extra = (
                    extra_cost
                    * (item.line_total or Decimal("0.00"))
                    / line_total
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                allocated_extra += item_extra

            line_value = (item.line_total or Decimal("0.00")) + item_extra
            allocated_costs[item.id] = (
                line_value / item.quantity
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        return allocated_costs

    @staticmethod
    def _stock_value_from_allocated_costs(items, allocated_unit_costs):
        stock_value = sum(
            item.quantity * allocated_unit_costs[item.id]
            for item in items
        )
        return Decimal(stock_value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    @staticmethod
    @transaction.atomic
    def cancel_invoice(invoice, user=None, reason=""):
        lock(invoice)
        if invoice.status == "draft":
            raise ValueError("Draft purchase invoices cannot be cancelled.")

        if invoice.status == "cancelled":
            raise ValueError("Purchase invoice is already cancelled.")

        if invoice.status != "posted":
            raise ValueError("Only posted purchase invoices can be cancelled.")

        if not invoice.journal_entry_id:
            raise ValueError("Posted purchase invoice has no linked journal entry.")

        if invoice.returned_amount:
            raise ValueError("Goods of this invoice were returned. Return the rest instead of cancelling it.")

        original_stock_tx = PurchaseService._get_original_stock_transaction(invoice)
        reversal_stock_tx = PurchaseService._create_reversal_stock_transaction(
            invoice=invoice,
            original_stock_tx=original_stock_tx,
            user=user,
        )
        reversal_journal_entry = PurchaseService._create_reversal_journal_entry(invoice)
        PaymentAllocationService.release_for_invoice(invoice)

        invoice.status = "cancelled"
        invoice.cancelled_by = user
        invoice.cancelled_at = timezone.now()
        invoice.cancellation_reason = reason or ""
        invoice.save(
            update_fields=[
                "status",
                "cancelled_by",
                "cancelled_at",
                "cancellation_reason",
                "updated_at",
            ]
        )

        return {
            "stock_transaction": reversal_stock_tx,
            "journal_entry": reversal_journal_entry,
        }

    @staticmethod
    def _get_original_stock_transaction(invoice):
        stock_tx = (
            StockTransaction.objects
            .filter(
                company=invoice.company,
                transaction_type="IN",
                status="posted",
                reference=invoice.invoice_number,
                # Invoice numbers repeat across branches; the warehouse belongs to one.
                source_warehouse=invoice.warehouse,
            )
            .prefetch_related("items__product")
            .order_by("-created_at")
            .first()
        )

        if not stock_tx:
            raise ValueError("Original posted stock transaction was not found.")

        return stock_tx

    @staticmethod
    def _create_reversal_stock_transaction(invoice, original_stock_tx, user=None):
        reversal_stock_tx = StockTransaction.objects.create(
            company=invoice.company,
            transaction_type="OUT",
            source_warehouse=original_stock_tx.source_warehouse,
            date=timezone.now().date(),
            reference=f"REV-{invoice.invoice_number}",
            notes=(
                f"Reversal of Purchase Invoice: {invoice.invoice_number}; "
                f"original stock transaction: {original_stock_tx.code}"
            ),
        )

        for original_item in original_stock_tx.items.select_related("product"):
            StockService.create_movement(
                transaction_obj=reversal_stock_tx,
                product=original_item.product,
                quantity=original_item.quantity,
                unit_cost=original_item.unit_cost,
                note=f"Reversal of Purchase Invoice {invoice.invoice_number}",
                lots=lots.moved(original_item),
            )

        StockService.post_transaction(reversal_stock_tx, user=user, as_it_was=True)
        return reversal_stock_tx

    @staticmethod
    def _create_reversal_journal_entry(invoice):
        original_entry = (
            JournalEntry.objects
            .select_related("journal", "company")
            .prefetch_related("items__account", "items__partner")
            .get(id=invoice.journal_entry_id)
        )

        if original_entry.status != "posted":
            raise ValueError("Only posted journal entries can be reversed.")

        reversal_entry = JournalEntry.objects.create(
            company=original_entry.company,
            # The reversal belongs to the same branch as the entry it cancels (F-02).
            branch=original_entry.branch,
            journal=original_entry.journal,
            date=timezone.now().date(),
            reference=f"REV-{invoice.invoice_number}",
            notes=(
                f"Reversal of Purchase Invoice {invoice.invoice_number}; "
                f"original journal entry: {original_entry.entry_number}"
            ),
        )

        for original_item in original_entry.items.select_related("account", "partner"):
            JournalItem.objects.create(
                entry=reversal_entry,
                account=original_item.account,
                partner=original_item.partner,
                description=f"Reversal: {original_item.description}",
                debit=original_item.credit,
                credit=original_item.debit,
            )

        reversal_entry.post()
        return reversal_entry
