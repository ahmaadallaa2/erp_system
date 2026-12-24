"""Executor (spec §12): replays the plan through the ERP's own posting services.

Each business day runs under the simulated clock (§12.3), in the fixed order of
§12.4. Invoices, payments and stock transactions are created with the models
(as the API serializers do) and posted, cancelled and allocated only with the
services the API views call, so journals, stock balances, average costs and
amounts paid are produced by the code under test. The exceptions of §12.2
(reorder points, deactivations, manual GEN entries) go through model saves.

Any exception stops the run; the error names the plan document that failed.
"""

from dataclasses import dataclass, field

from django.db import transaction

from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.payment import Payment
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.accounting.services.payment_service import PaymentService
from apps.inventory.models import StockBalance, StockTransaction
from apps.inventory.services.stock_service import StockService
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.purchases.services.purchase_service import PurchaseService
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.sales.services.sales_service import SalesService

from .clock import simulated_clock
from .masterdata.catalog import MasterData
from .masterdata.writer import MasterDataRecord
from .planner.model import Plan


class ExecutionError(RuntimeError):
    """A planned document was refused by the ERP."""


@dataclass
class ExecutionResult:
    sales: dict = field(default_factory=dict)  # plan key -> SalesInvoice
    purchases: dict = field(default_factory=dict)
    transfers: dict = field(default_factory=dict)
    payments: dict = field(default_factory=dict)
    journals: dict = field(default_factory=dict)
    counts: dict = field(default_factory=dict)


class Executor:
    def __init__(self, md: MasterData, record: MasterDataRecord, plan: Plan):
        self.md, self.record, self.plan = md, record, plan
        self.result = ExecutionResult()
        self.counts = self.result.counts

    # ------------------------------------------------------------------ helpers

    def _count(self, name):
        self.counts[name] = self.counts.get(name, 0) + 1

    def _user(self, key):
        return self.record.users[key]

    # ------------------------------------------------------------------ documents

    def purchase(self, p):
        invoice = PurchaseInvoice.objects.create(
            company=self.record.companies[p.company],
            branch=self.record.branches[p.branch],
            supplier=self.record.partners[p.supplier],
            warehouse=self.record.warehouses[p.warehouse],
            invoice_date=p.date,
            shipping_cost=p.shipping,
            clearance_cost=p.clearance,
        )
        for line in p.lines:
            PurchaseInvoiceItem.objects.create(
                invoice=invoice, product=self.record.products[line.product],
                quantity=line.quantity, unit_price=line.unit_price,
            )
        if p.status == "posted":
            invoice.refresh_from_db()
            PurchaseService.post_invoice(invoice, user=self._user(p.poster))
        self.result.purchases[p.key] = invoice
        self._count(f"purchases_{p.status}")

    def transfer(self, t):
        tx = StockTransaction.objects.create(
            company=self.record.companies[t.company],
            transaction_type="TRANSFER",
            source_warehouse=self.record.warehouses[t.source],
            destination_warehouse=self.record.warehouses[t.destination],
            date=t.date,
            notes="Showroom replenishment" if "sc-13" not in t.tags else "Cross-branch transfer",
        )
        for line in t.lines:
            StockService.create_movement(tx, self.record.products[line.product], line.quantity)
        StockService.post_transaction(tx, user=self._user(t.poster))
        self.result.transfers[t.key] = tx
        self._count("transfers")

    def sale(self, s):
        invoice = SalesInvoice.objects.create(
            company=self.record.companies[s.company],
            branch=self.record.branches[s.branch],
            customer=self.record.partners[s.customer],
            warehouse=self.record.warehouses[s.warehouse],
            date=s.date,
        )
        for line in s.lines:
            SalesInvoiceItem.objects.create(
                invoice=invoice, product=self.record.products[line.product],
                quantity=line.quantity, unit_price=line.unit_price,
            )
        if s.status == "posted":
            invoice.refresh_from_db()
            SalesService.post_invoice(invoice, user=self._user(s.poster))
        self.result.sales[s.key] = invoice
        self._count(f"sales_{s.status}")

    def cancel_sale(self, key, plan_sale):
        invoice = self.result.sales[key]
        invoice.refresh_from_db()
        SalesService.cancel_invoice(invoice, user=self._user(plan_sale.poster), reason="Cancelled at the customer's request")
        self._count("sales_cancelled")

    def payment(self, p):
        payment = Payment.objects.create(
            company=self.record.companies[p.company],
            branch=self.record.branches[p.branch],
            partner=self.record.partners[p.partner],
            payment_type=p.payment_type,
            payment_method=p.method,
            account=self.record.accounts[(p.company, p.account)],
            amount=p.amount,
            date=p.date,
            notes="Advance payment" if "sc-07-advance" in p.tags else "",
        )
        if p.status == "posted":
            PaymentService.post_payment(payment, user=self._user(p.poster))
            invoice_type = "sales" if p.payment_type == "inbound" else "purchase"
            source = self.result.sales if invoice_type == "sales" else self.result.purchases
            for alloc in p.allocations:
                PaymentAllocationService.allocate_payment(
                    payment.pk, source[alloc.invoice].pk, invoice_type, alloc.amount,
                    company=payment.company, branch=payment.branch,
                )
        self.result.payments[p.key] = payment
        self._count(f"payments_{p.payment_type}_{p.status}")

    def cancel_payment(self, key, plan_payment):
        payment = self.result.payments[key]
        payment.refresh_from_db()
        PaymentService.cancel_payment(payment, user=self._user(plan_payment.poster), reason="Cheque returned by the bank")
        self._count("payments_cancelled")

    def reorder_point(self, rp):
        w = self.md_warehouses[rp.warehouse]
        balance = StockBalance.objects.get(
            company=self.record.companies[w.company],
            warehouse=self.record.warehouses[rp.warehouse],
            product=self.record.products[rp.product],
        )
        balance.reorder_point = rp.reorder_point
        balance.save(update_fields=["reorder_point", "updated_at"])
        self._count("reorder_points")

    def deactivate(self, key):
        obj = self.record.products.get(key) or self.record.partners[key]
        obj.is_active = False
        obj.save(update_fields=["is_active", "updated_at"])
        self._count("deactivations")

    def journal(self, j):
        entry = JournalEntry.objects.create(
            company=self.record.companies[j.company],
            journal=self.record.journals[j.company],
            date=j.date,
            reference=j.reference,
            notes=j.notes,
        )
        for line in j.lines:
            JournalItem.objects.create(
                entry=entry, account=self.record.accounts[(j.company, line.account)],
                debit=line.debit, credit=line.credit, description=line.description,
            )
        entry.post()
        self.result.journals[j.key] = entry
        self._count("journals")

    # ------------------------------------------------------------------ run

    def run(self, progress=None) -> ExecutionResult:
        self.md_warehouses = {w.key: w for w in self.md.warehouses}
        sales_by_key = {}
        payments_by_key = {}
        first = next(iter(self.plan.days))
        with simulated_clock(first) as clock:
            for d, day in self.plan.days.items():
                clock.set_date(d)
                current = None
                try:
                    with transaction.atomic():
                        for current in day.purchases:
                            self.purchase(current)
                        for current in day.transfers:
                            self.transfer(current)
                        for current in day.sales:
                            sales_by_key[current.key] = current
                            self.sale(current)
                        for current in day.sales_cancellations:
                            self.cancel_sale(current, sales_by_key[current])
                        for current in day.inbound_payments:
                            payments_by_key[current.key] = current
                            self.payment(current)
                        for current in day.payment_cancellations:
                            self.cancel_payment(current, payments_by_key[current])
                        for current in day.outbound_payments:
                            payments_by_key[current.key] = current
                            self.payment(current)
                        for current in day.reorder_points:
                            self.reorder_point(current)
                        for current in day.deactivations:
                            self.deactivate(current)
                        for current in day.journals:
                            self.journal(current)
                except Exception as exc:
                    label = getattr(current, "key", current)
                    raise ExecutionError(f"{d}: {label} was refused: {exc}") from exc
                if progress and d.day == 1:
                    progress(d)
        return self.result


def execute_plan(md: MasterData, record: MasterDataRecord, plan: Plan, progress=None) -> ExecutionResult:
    return Executor(md, record, plan).run(progress=progress)
