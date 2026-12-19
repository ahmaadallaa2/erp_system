"""Line-level facts from the two independent sources (spec §14.4).

``plan_facts`` reads the in-memory plan, before or without the database.
``db_facts`` reads the database with plain ORM queries (no report service, no
``analytics_agent``). Both return the same structure, keyed by ERP codes and
document numbers, so the same simple sums turn either into the ground-truth
tables and the two results can be compared exactly.

Posted documents only: draft and cancelled invoices are excluded, and so are
cancelled payments and the allocations they released. Stock movements include
the movements of cancelled invoices and their reversals, as the stock ledger
does.
"""

from collections import namedtuple
from decimal import Decimal

from apps.accounting.models import Payment, PaymentAllocation
from apps.inventory.models import StockBalance, StockMovement, Warehouse
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem

from ..synthetic.masterdata.catalog import MasterData
from ..synthetic.planner.model import Plan
from .codes import Codes

SaleLine = namedtuple("SaleLine", "company branch date customer product category quantity total doc")
PurchaseLine = namedtuple("PurchaseLine", "company branch date supplier product category quantity total doc")
PurchaseDoc = namedtuple("PurchaseDoc", "company branch date supplier lines_total extras total doc")
PaymentFact = namedtuple("PaymentFact", "company branch date payment_type method partner amount doc")
OpenInvoice = namedtuple("OpenInvoice", "kind company branch partner date total doc")
AllocationFact = namedtuple("AllocationFact", "invoice payment date amount")
Movement = namedtuple("Movement", "company branch warehouse product date direction quantity")
Balance = namedtuple("Balance", "company branch warehouse product quantity reorder_point")


class Facts:
    def __init__(self):
        self.sales = []
        self.purchase_lines = []
        self.purchases = []
        self.payments = []
        self.open_invoices = []
        self.allocations = []
        self.movements = []
        self.balances = []

    def sort(self):
        for name in vars(self):
            getattr(self, name).sort()
        return self


def plan_facts(md: MasterData, plan: Plan, codes: Codes) -> Facts:
    f = Facts()
    e, doc = codes.entity, codes.documents
    product = {p.key: p for p in md.products}
    category = {c.key: c.code for c in md.categories}
    wh_branch = {w.key: e[w.branch] for w in md.warehouses}
    cancelled_payments = {key for day in plan.days.values() for key in day.payment_cancellations}

    def stock_line(line):
        return product[line.product].product_type != "service"

    for day in plan.days.values():
        for p in day.purchases:
            if p.status != "posted":
                continue
            br = e[p.branch]
            for line in p.lines:
                f.purchase_lines.append(PurchaseLine(p.company, br, p.date, e[p.supplier], e[line.product],
                                                     category[product[line.product].category], line.quantity, line.total, doc[p.key]))
                if stock_line(line):
                    f.movements.append(Movement(p.company, wh_branch[p.warehouse], e[p.warehouse], e[line.product], p.date, "in", line.quantity))
            f.purchases.append(PurchaseDoc(p.company, br, p.date, e[p.supplier], p.lines_total, p.shipping + p.clearance, p.total, doc[p.key]))
            f.open_invoices.append(OpenInvoice("purchase", p.company, br, e[p.supplier], p.date, p.total, doc[p.key]))
        for s in day.sales:
            if s.status != "posted":
                continue
            br = e[s.branch]
            for line in s.lines:
                if stock_line(line):
                    f.movements.append(Movement(s.company, wh_branch[s.warehouse], e[s.warehouse], e[line.product], s.date, "out", line.quantity))
                    if s.cancel_on:
                        f.movements.append(Movement(s.company, wh_branch[s.warehouse], e[s.warehouse], e[line.product], s.cancel_on, "in", line.quantity))
                if not s.cancel_on:
                    f.sales.append(SaleLine(s.company, br, s.date, e[s.customer], e[line.product],
                                            category[product[line.product].category], line.quantity, line.total, doc[s.key]))
            if not s.cancel_on:
                f.open_invoices.append(OpenInvoice("sales", s.company, br, e[s.customer], s.date, s.total, doc[s.key]))
        for t in day.transfers:
            for line in t.lines:
                f.movements.append(Movement(t.company, wh_branch[t.source], e[t.source], e[line.product], t.date, "transfer_out", line.quantity))
                f.movements.append(Movement(t.company, wh_branch[t.destination], e[t.destination], e[line.product], t.date, "transfer_in", line.quantity))
        for pay in day.inbound_payments + day.outbound_payments:
            if pay.status != "posted" or pay.key in cancelled_payments:
                continue
            f.payments.append(PaymentFact(pay.company, e[pay.branch], pay.date, pay.payment_type, pay.method, e[pay.partner], pay.amount, doc[pay.key]))
            for alloc in pay.allocations:
                f.allocations.append(AllocationFact(doc[alloc.invoice], doc[pay.key], pay.date, alloc.amount))
    company_of_wh = {w.key: w.company for w in md.warehouses}
    for (wh, prod), qty in plan.final_stock.items():
        f.balances.append(Balance(company_of_wh[wh], wh_branch[wh], e[wh], e[prod], qty, plan.final_reorder_points.get((wh, prod), Decimal("0"))))
    return f.sort()


def db_facts(codes: Codes) -> Facts:
    f = Facts()
    company, branch, partner = codes.company_by_pk, codes.branch_by_pk, codes.partner_by_pk
    product, warehouse = codes.product_by_pk, codes.warehouse_by_pk
    wh_branch = {pk: branch[b] for pk, b in Warehouse.objects.values_list("pk", "branch_id")}

    sales_docs = {}
    for pk, c, b, cust, d, number, total in SalesInvoice.objects.filter(status="posted").values_list(
        "pk", "company_id", "branch_id", "customer_id", "date", "invoice_number", "total_amount"
    ):
        ref = codes.doc_ref(b, number)
        sales_docs[pk] = (company[c], branch[b], d, partner[cust], ref)
        f.open_invoices.append(OpenInvoice("sales", company[c], branch[b], partner[cust], d, total, ref))
    for inv, prod, qty, total in SalesInvoiceItem.objects.filter(invoice_id__in=sales_docs).values_list(
        "invoice_id", "product_id", "quantity", "line_total"
    ):
        c, b, d, cust, ref = sales_docs[inv]
        sku, cat, _ = product[prod]
        f.sales.append(SaleLine(c, b, d, cust, sku, cat, qty, total, ref))

    purchase_docs = {}
    for pk, c, b, sup, d, number, total, shipping, clearance in PurchaseInvoice.objects.filter(status="posted").values_list(
        "pk", "company_id", "branch_id", "supplier_id", "invoice_date", "invoice_number", "total_amount", "shipping_cost", "clearance_cost"
    ):
        ref = codes.doc_ref(b, number)
        purchase_docs[pk] = [company[c], branch[b], d, partner[sup], ref, Decimal("0.00"), shipping + clearance, total]
        f.open_invoices.append(OpenInvoice("purchase", company[c], branch[b], partner[sup], d, total, ref))
    for inv, prod, qty, total in PurchaseInvoiceItem.objects.filter(invoice_id__in=purchase_docs).values_list(
        "invoice_id", "product_id", "quantity", "line_total"
    ):
        doc = purchase_docs[inv]
        sku, cat, _ = product[prod]
        f.purchase_lines.append(PurchaseLine(doc[0], doc[1], doc[2], doc[3], sku, cat, qty, total, doc[4]))
        doc[5] += total
    for c, b, d, sup, ref, lines_total, extras, total in purchase_docs.values():
        f.purchases.append(PurchaseDoc(c, b, d, sup, lines_total, extras, total, ref))

    payment_ref = {}
    for pk, c, b, d, ptype, method, part, amount, number in Payment.objects.filter(status="posted").values_list(
        "pk", "company_id", "branch_id", "date", "payment_type", "payment_method", "partner_id", "amount", "voucher_number"
    ):
        ref = codes.doc_ref(b, number)
        payment_ref[pk] = (ref, d)
        f.payments.append(PaymentFact(company[c], branch[b], d, ptype, method, partner[part], amount, ref))
    invoice_ref = {}
    for model in (SalesInvoice, PurchaseInvoice):
        for pk, b, number in model._base_manager.values_list("pk", "branch_id", "invoice_number"):
            invoice_ref[str(pk)] = codes.doc_ref(b, number)
    for pay, inv, amount in PaymentAllocation._base_manager.filter(is_deleted=False, payment_id__in=payment_ref).values_list(
        "payment_id", "invoice_object_id", "amount"
    ):
        ref, d = payment_ref[pay]
        f.allocations.append(AllocationFact(invoice_ref[str(inv)], ref, d, amount))

    for c, ttype, src, dst, d, prod, qty in StockMovement.objects.filter(transaction__status="posted").values_list(
        "transaction__company_id", "transaction__transaction_type", "transaction__source_warehouse_id",
        "transaction__destination_warehouse_id", "transaction__date", "product_id", "quantity",
    ):
        sku = product[prod][0]
        if ttype == "TRANSFER":
            f.movements.append(Movement(company[c], wh_branch[src], warehouse[src], sku, d, "transfer_out", qty))
            f.movements.append(Movement(company[c], wh_branch[dst], warehouse[dst], sku, d, "transfer_in", qty))
        else:
            wh = src or dst
            f.movements.append(Movement(company[c], wh_branch[wh], warehouse[wh], sku, d, "in" if ttype == "IN" else "out", qty))
    for c, wh, prod, qty, rop in StockBalance.objects.values_list("company_id", "warehouse_id", "product_id", "quantity", "reorder_point"):
        f.balances.append(Balance(company[c], wh_branch[wh], warehouse[wh], product[prod][0], qty, rop))
    return f.sort()
