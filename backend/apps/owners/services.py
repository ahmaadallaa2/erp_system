"""Shares, money in and out, and profit distributions. Rules and reasons: ADR-0014."""

from datetime import timedelta
from decimal import ROUND_DOWN, Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from apps.accounting.models import Account
from apps.accounting.services.entries import (
    Line,
    check_money_account,
    journal,
    lock_account,
    money_journal,
    reverse_entry,
    write_entry,
)
from apps.accounting.services.reports import FinancialReportService
from apps.accounting.services.system_accounts import system_account
from apps.core.api.exceptions import Conflict
from apps.core.models import Company
from apps.core.services.clock import dashboard_today
from apps.notifications.services import Kind as Notice
from apps.notifications.services import people_who_may, settled, tell

from .models import ZERO, Distribution, DistributionLine, Movement, Owner, Share, ShareTable

HUNDRED = Decimal("100")
CENT = Decimal("0.01")
Kind = Movement.Kind
IN = (Kind.CAPITAL_IN, Kind.DEPOSIT)
CAPITAL = (Kind.CAPITAL_IN, Kind.CAPITAL_OUT)


def capital_account(company):
    """The capital of the standard chart, or one of its own when the company has changed that."""
    standard = Account.objects.filter(
        company=company, code="3001", account_type="equity", is_postable=True, is_active=True, is_deleted=False
    ).first()
    return standard or system_account(company, "owners_capital")


def _lock_company(company):
    """Two people who spend the same profit, or change the shares, at the same moment must see each other."""
    return Company.objects.select_for_update(no_key=True).get(pk=company.pk)


# ---------- Shares ----------


def shares_on(company, day) -> ShareTable | None:
    return ShareTable.objects.filter(company=company, effective_from__lte=day).order_by("-effective_from").first()


@transaction.atomic
def write_shares(user, *, effective_from, notes, shares) -> ShareTable:
    """`shares`: dicts of owner, ownership and profit. Each column adds up to 100 exactly."""
    company = _lock_company(user.company)
    if not shares or len({s["owner"].pk for s in shares}) != len(shares):
        raise ValidationError({"shares": "Each owner appears once."})
    for column in ("ownership", "profit"):
        total = sum((s[column] for s in shares), ZERO)
        if total != HUNDRED:
            raise ValidationError({"shares": f"The {column} percentages add up to {total.normalize():f}, not to 100."})
    if ShareTable.objects.filter(company=company, effective_from=effective_from).exists():
        raise ValidationError({"effective_from": "There are shares that start on this day already."})
    used = _approved(company).filter(period_end__gte=effective_from).order_by("-period_end").first()
    if used:
        raise ValidationError(
            {"effective_from": f"Profit until {used.period_end} was divided already ({used.number}). Choose a later day."}
        )
    table = ShareTable.objects.create(company=company, effective_from=effective_from, notes=notes, created_by=user)
    Share.objects.bulk_create(Share(table=table, **share) for share in shares)
    return table


@transaction.atomic
def delete_shares(pk):
    table = ShareTable.objects.select_for_update().get(pk=pk)
    if table.distributions.exists():
        raise ValidationError("Profit was divided with these shares, so they stay.")
    table.delete()


# ---------- What an owner has ----------


def _approved(company):
    return Distribution.objects.filter(company=company, status=Distribution.Status.APPROVED)


def _signed(rows):
    """(what came in) - (what went out) of posted movements."""
    sums = rows.filter(status="posted").aggregate(
        came=Sum("amount", filter=Q(kind__in=IN)), went=Sum("amount", filter=~Q(kind__in=IN))
    )
    return (sums["came"] or ZERO) - (sums["went"] or ZERO)


def paid_capital(owner):
    return owner.opening_capital + _signed(owner.movements.filter(kind__in=CAPITAL))


def _entitled(lines):
    return lines.filter(distribution__status="approved").aggregate(sum=Sum("amount"))["sum"] or ZERO


def current_balance(owner):
    """What the company owes this owner now. Below zero: the owner took more than was due."""
    return _entitled(owner.distribution_lines) + _signed(owner.movements.exclude(kind__in=CAPITAL))


# ---------- Money in and out ----------


def _locked(model, pk, *statuses):
    row = model.objects.select_for_update().get(pk=pk)
    if row.status not in statuses:
        raise Conflict("The document has changed. Refresh the page.")
    return row


@transaction.atomic
def approve_movement(pk, user) -> Movement:
    """Posts it: the money moves between the owner and the cash or bank account."""
    movement = _locked(Movement, pk, Movement.Status.DRAFT)
    owner = Owner.objects.select_for_update().get(pk=movement.owner_id)
    company, amount, kind = movement.company, movement.amount, movement.kind
    check_money_account(company, movement.account)
    money = lock_account(movement.account)

    if kind == Kind.CAPITAL_IN:
        left = owner.agreed_capital - paid_capital(owner)
        if amount > left:
            raise ValidationError(f"Only {left} of the agreed capital is left. Raise the agreed capital first.")
    elif kind == Kind.CAPITAL_OUT and amount > paid_capital(owner):
        raise ValidationError(f"This owner has paid in {paid_capital(owner)} of capital.")
    if kind not in IN and amount > money.current_balance:
        raise ValidationError(f"The account has {money.current_balance}, which is less than this amount.")

    side = capital_account(company) if kind in CAPITAL else system_account(company, "owners_current")
    signed = amount if kind in IN else -amount
    about = f"{owner.name}: {movement.notes or movement.get_kind_display()}"
    movement.journal_entry = write_entry(
        company=company,
        branch=None,
        journal=money_journal(money),
        date=movement.date,
        reference=movement.number,
        notes=about,
        lines=[Line(money, signed, about), Line(side, -signed, about)],
    )
    movement.status, movement.posted_by, movement.posted_at = Movement.Status.POSTED, user, timezone.now()
    movement.save()
    settled(movement, Notice.OWNER_MOVEMENT_SENT)
    tell([movement.created_by], Notice.OWNER_MOVEMENT_APPROVED, movement, actor=user, detail=owner.name)
    return movement


def movement_sent(movement, user):
    approvers = people_who_may(movement.company, "owners.movement.approve")
    tell(approvers, Notice.OWNER_MOVEMENT_SENT, movement, actor=user, detail=movement.owner.name)


@transaction.atomic
def cancel_movement(pk, user, reason) -> Movement:
    movement = _locked(Movement, pk, Movement.Status.POSTED)
    owner = Owner.objects.select_for_update().get(pk=movement.owner_id)
    if movement.kind == Kind.CAPITAL_IN and paid_capital(owner) - movement.amount < 0:
        raise ValidationError("Part of this capital was paid back. Cancel that first.")
    _cancel(movement, user, reason)
    return movement


def _cancel(document, user, reason):
    reverse_entry(
        document.journal_entry, reference=f"REV-{document.number}", notes=f"Reversal of {document.number}: {reason}".rstrip(": ")
    )
    document.status = "cancelled"
    document.cancelled_by, document.cancelled_at, document.cancellation_reason = user, timezone.now(), reason
    document.save()


# ---------- Dividing profit ----------


def split(amount, percents):
    """`percents`: {key: percent}, together 100. Whole cents that add up to the amount: the largest remainders get the rest."""
    exact = {key: amount * percent / HUNDRED for key, percent in percents.items()}
    parts = {key: value.quantize(CENT, ROUND_DOWN) for key, value in exact.items()}
    left = int((amount - sum(parts.values(), ZERO)) / CENT)
    for key in sorted(exact, key=lambda k: (parts[k] - exact[k], str(k)))[:left]:
        parts[key] += CENT
    return parts


def net_profit(company, start=None, end=None):
    return FinancialReportService.income_statement(company, start_date=start, end_date=end)["net_profit"]


def undistributed(company, until):
    """
    The profit that is left to divide: all profit up to `until`, without what was divided. A later loss counts too, so
    nobody divides money that the company has lost since.
    """
    profit = min(net_profit(company, end=until), net_profit(company, end=max(until, dashboard_today())))
    return profit - (_approved(company).aggregate(sum=Sum("amount"))["sum"] or ZERO)


def propose(company, start, end, amount=None) -> dict:
    """What a distribution of this period would be. Raises the reason when it cannot be."""
    if end < start:
        raise ValidationError({"period_end": "The period ends before it starts."})
    if end > dashboard_today():
        raise ValidationError({"period_end": "Choose a period that is over. Its profit is not known yet."})
    table = shares_on(company, start)
    if table is None:
        raise ValidationError({"period_start": f"No shares are known on {start}. Add shares that start on or before this day."})
    change = ShareTable.objects.filter(company=company, effective_from__gt=start, effective_from__lte=end).order_by("effective_from").first()
    if change:
        day = change.effective_from
        raise ValidationError(
            {"period_end": f"The shares changed on {day}. Divide the profit until {day - timedelta(days=1)} first, and the rest apart."}
        )
    profit, available = net_profit(company, start, end), undistributed(company, end)
    if amount is None:
        amount = max(min(profit, available), ZERO)
    shares = table.shares.select_related("owner")
    parts = split(amount, {share.owner_id: share.profit for share in shares})
    return {
        "shares": table,
        "net_profit": profit,
        "available": available,
        "amount": amount,
        "earlier": _approved(company).filter(period_start__lte=end, period_end__gte=start).aggregate(sum=Sum("amount"))["sum"] or ZERO,
        "lines": [{"owner": s.owner, "percent": s.profit, "amount": parts[s.owner_id]} for s in shares],
    }


def _refuse_too_much(amount, available):
    if amount > available:
        raise ValidationError({"amount": f"Only {max(available, ZERO)} of profit is left to divide."})


@transaction.atomic
def write_distribution(user, *, date, period_start, period_end, amount, notes, existing=None) -> Distribution:
    company = user.company
    plan = propose(company, period_start, period_end, amount)
    _refuse_too_much(amount, plan["available"])
    if date < period_end:
        raise ValidationError({"date": "The day of the entry is before the end of the period."})
    if existing:
        document = _locked(Distribution, existing, Distribution.Status.DRAFT)
        document.lines.all().delete()
    else:
        document = Distribution(company=company, created_by=user)
    document.date, document.period_start, document.period_end = date, period_start, period_end
    document.amount, document.notes = amount, notes
    document.shares, document.net_profit = plan["shares"], plan["net_profit"]
    document.save()
    DistributionLine.objects.bulk_create(DistributionLine(distribution=document, **line) for line in plan["lines"])
    approvers = people_who_may(company, "owners.distribution.approve")
    tell(approvers, Notice.DISTRIBUTION_SENT, document, actor=user, detail=f"{period_start} – {period_end}")
    return document


@transaction.atomic
def approve_distribution(pk, user) -> Distribution:
    """Takes the profit out of the equity of the company and owes it to the owners. No money moves yet."""
    _lock_company(user.company)
    document = _locked(Distribution, pk, Distribution.Status.DRAFT)
    company = document.company
    # The books may have changed since the draft was written, and so may the shares.
    plan = propose(company, document.period_start, document.period_end, document.amount)
    _refuse_too_much(document.amount, plan["available"])
    if plan["shares"] != document.shares:
        raise Conflict("The shares have changed since. Open the draft and save it again.")
    document.net_profit = plan["net_profit"]
    about = f"Profit of {document.period_start} to {document.period_end}"
    owed = system_account(company, "owners_current")
    document.journal_entry = write_entry(
        company=company,
        branch=None,
        journal=journal(company, "GEN"),
        date=document.date,
        reference=document.number,
        notes=document.notes or about,
        lines=[
            Line(system_account(company, "distributed_profits"), document.amount, about),
            *(Line(owed, -line.amount, f"{line.owner.name}: {about}") for line in document.lines.select_related("owner")),
        ],
    )
    document.status, document.approved_by, document.approved_at = Distribution.Status.APPROVED, user, timezone.now()
    document.save()
    settled(document, Notice.DISTRIBUTION_SENT)
    tell([document.created_by], Notice.DISTRIBUTION_APPROVED, document, actor=user)
    return document


@transaction.atomic
def cancel_distribution(pk, user, reason) -> Distribution:
    document = _locked(Distribution, pk, Distribution.Status.APPROVED)
    _cancel(document, user, reason)
    return document


# ---------- Reading ----------


def summary(company) -> dict:
    """Every owner with what they hold, paid, and have coming; and whether the books say the same."""
    today = dashboard_today()
    table = shares_on(company, today)
    shares = {share.owner_id: share for share in table.shares.all()} if table else {}
    rows = []
    for owner in Owner.objects.filter(company=company):
        share = shares.get(owner.pk)
        money = owner.movements.filter(status="posted")
        paid, balance = paid_capital(owner), current_balance(owner)
        rows.append(
            {
                "owner": owner,
                "ownership": share.ownership if share else ZERO,
                "profit": share.profit if share else ZERO,
                "paid": paid,
                "left": owner.agreed_capital - paid,
                "entitled": _entitled(owner.distribution_lines),
                "withdrawn": money.filter(kind=Kind.WITHDRAWAL).aggregate(sum=Sum("amount"))["sum"] or ZERO,
                "balance": balance,
            }
        )
    rows.sort(key=lambda row: (-row["ownership"], row["owner"].name))
    current = Account.objects.filter(company=company, system_role="owners_current", is_deleted=False).first()
    capital_in_books = capital_account(company).current_balance if rows else ZERO
    current_in_books = current.current_balance if current else ZERO
    year = today.replace(month=1, day=1)
    return {
        "as_of": today,
        "shares_from": table.effective_from if table else None,
        "owners": rows,
        "year_profit": net_profit(company, year, today),
        "available": undistributed(company, today),
        "books": {
            "capital": capital_in_books,
            "capital_difference": capital_in_books - sum((row["paid"] for row in rows), ZERO),
            "current": current_in_books,
            "current_difference": current_in_books - sum((row["balance"] for row in rows), ZERO),
        },
        "waiting": waiting(company),
    }


def waiting(company) -> int:
    """Documents that wait for approval."""
    return (
        Movement.objects.filter(company=company, status="draft").count()
        + Distribution.objects.filter(company=company, status="draft").count()
    )


def statement(owner) -> dict:
    """Everything between the company and one owner, oldest first, with what each step left."""
    events = [
        {"date": m.date, "at": m.posted_at, "kind": m.kind, "number": m.number, "id": m.pk, "notes": m.notes,
         "amount": m.amount if m.kind in IN else -m.amount}
        for m in owner.movements.filter(status="posted")
    ]  # fmt: skip
    events += [
        {"date": d.distribution.date, "at": d.distribution.approved_at, "kind": "profit", "number": d.distribution.number,
         "id": d.distribution_id, "notes": d.distribution.notes, "amount": d.amount}
        for d in owner.distribution_lines.filter(distribution__status="approved").select_related("distribution")
    ]  # fmt: skip
    events.sort(key=lambda e: (e["date"], e["at"]))
    capital, current = owner.opening_capital, ZERO
    for event in events:
        if event["kind"] in CAPITAL:
            capital += event["amount"]
        else:
            current += event["amount"]
        event["capital"], event["current"] = capital, current
    return {"opening_capital": owner.opening_capital, "capital": capital, "current": current, "rows": events}
