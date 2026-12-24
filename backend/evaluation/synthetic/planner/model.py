"""The plan: every document the executor will create, day by day (spec §12.4).

Inside a day, documents are executed in this order: purchases → transfers →
sales → sales cancellations → inbound payments → payment cancellations →
outbound payments → reorder points → deactivations → journal entries.
"""

import hashlib
import json
from dataclasses import asdict, dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal


@dataclass(frozen=True)
class Line:
    product: str  # ProductSpec key
    quantity: Decimal
    unit_price: Decimal

    @property
    def total(self) -> Decimal:
        return (self.quantity * self.unit_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class SalesInvoicePlan:
    key: str
    company: str
    branch: str
    warehouse: str
    customer: str
    date: date
    lines: tuple[Line, ...]
    status: str  # posted or draft (a cancelled invoice is posted, then cancelled on cancel_on)
    poster: str  # UserSpec key
    cancel_on: date | None = None
    tags: tuple[str, ...] = ()

    @property
    def total(self) -> Decimal:
        return sum((line.total for line in self.lines), Decimal("0.00"))


@dataclass(frozen=True)
class PurchaseInvoicePlan:
    key: str
    company: str
    branch: str
    warehouse: str
    supplier: str
    date: date
    lines: tuple[Line, ...]
    shipping: Decimal
    clearance: Decimal
    status: str
    poster: str
    tags: tuple[str, ...] = ()

    @property
    def lines_total(self) -> Decimal:
        return sum((line.total for line in self.lines), Decimal("0.00"))

    @property
    def total(self) -> Decimal:
        return self.lines_total + self.shipping + self.clearance


@dataclass(frozen=True)
class TransferLine:
    product: str
    quantity: Decimal


@dataclass(frozen=True)
class TransferPlan:
    key: str
    company: str
    date: date
    source: str  # WarehouseSpec key
    destination: str
    lines: tuple[TransferLine, ...]
    poster: str
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class Allocation:
    invoice: str  # SalesInvoicePlan or PurchaseInvoicePlan key
    amount: Decimal


@dataclass(frozen=True)
class PaymentPlan:
    key: str
    company: str
    branch: str
    partner: str
    payment_type: str  # inbound or outbound
    method: str  # cash or bank
    account: str  # account code: 1001 bank, 1002 cash
    amount: Decimal
    date: date
    allocations: tuple[Allocation, ...]
    status: str  # posted or draft
    poster: str
    cancel_on: date | None = None
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class JournalLine:
    account: str
    debit: Decimal
    credit: Decimal
    description: str


@dataclass(frozen=True)
class JournalPlan:
    key: str
    company: str
    date: date
    reference: str
    notes: str
    lines: tuple[JournalLine, ...]
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class ReorderPointPlan:
    warehouse: str
    product: str
    reorder_point: Decimal
    reason: str = "quarterly"


@dataclass
class DayPlan:
    date: date
    purchases: list[PurchaseInvoicePlan] = field(default_factory=list)
    transfers: list[TransferPlan] = field(default_factory=list)
    sales: list[SalesInvoicePlan] = field(default_factory=list)
    sales_cancellations: list[str] = field(default_factory=list)
    inbound_payments: list[PaymentPlan] = field(default_factory=list)
    payment_cancellations: list[str] = field(default_factory=list)
    outbound_payments: list[PaymentPlan] = field(default_factory=list)
    reorder_points: list[ReorderPointPlan] = field(default_factory=list)
    deactivations: list[str] = field(default_factory=list)
    journals: list[JournalPlan] = field(default_factory=list)


@dataclass(frozen=True)
class AnomalyLabel:
    kind: str  # large_invoice, spike_day, duplicate_payment
    company: str
    reference: str  # document key or "branch:date"
    date: date
    note: str


@dataclass
class Plan:
    days: dict  # date -> DayPlan, in date order
    anomalies: list[AnomalyLabel] = field(default_factory=list)
    special_cases: dict = field(default_factory=dict)  # sc id -> list of str facts
    lost_demand: dict = field(default_factory=dict)  # (company, warehouse key) -> units not sold for lack of stock
    final_stock: dict = field(default_factory=dict)  # (warehouse key, product key) -> Decimal
    final_reorder_points: dict = field(default_factory=dict)

    def all_sales(self):
        return [s for day in self.days.values() for s in day.sales]

    def all_purchases(self):
        return [p for day in self.days.values() for p in day.purchases]

    def all_payments(self):
        return [p for day in self.days.values() for p in day.inbound_payments + day.outbound_payments]

    def all_transfers(self):
        return [t for day in self.days.values() for t in day.transfers]

    def all_journals(self):
        return [j for day in self.days.values() for j in day.journals]

    def sha256(self) -> str:
        """Canonical hash of the plan (spec §13.3)."""
        payload = {
            "days": [asdict(day) for day in self.days.values()],
            "anomalies": [asdict(a) for a in self.anomalies],
        }
        text = json.dumps(payload, sort_keys=True, default=str, ensure_ascii=False, separators=(",", ":"))
        return hashlib.sha256(text.encode("utf-8")).hexdigest()
