"""Salaries by month, advances and the monthly payroll. Rules and reasons: ADR-0015."""

from calendar import monthrange
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import DecimalField, F, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce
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
from apps.accounting.services.system_accounts import system_account
from apps.core.api.exceptions import Conflict
from apps.core.models import Company
from apps.core.services.clock import dashboard_today
from apps.core.services.locks import lock_by_id
from apps.notifications.services import Kind, people_who_may, settled, tell
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch

from .models import MONTH_DAYS, PARTS, ZERO, Advance, Employee, PayrollLine, PayrollRun, Repayment, Salary

Run, Asked = PayrollRun.Status, Advance.Status
OPEN_RUNS = (Run.DRAFT, Run.SUBMITTED)
DONE_RUNS = (Run.APPROVED, Run.PAID)
TENTH, HALF = Decimal("0.1"), Decimal("0.5")


# ---------- Months ----------


def month_end(month):
    return month.replace(day=monthrange(month.year, month.month)[1])


def next_month(month):
    return month_end(month) + timedelta(days=1)


def days_worked(employee, month):
    """Out of 30, whatever the month. Someone who joined or left inside the month gets the days between."""
    last = month_end(month)
    start, end = max(employee.hired_on, month), min(employee.left_on or last, last)
    if start == month and end == last:
        return MONTH_DAYS
    return max(min((end - start).days + 1, MONTH_DAYS), 0)


# ---------- Employees and salaries ----------


def _salary_total(month):
    """The salary of the employee in the outer query that holds in `month`."""
    rows = Salary.objects.filter(employee=OuterRef("pk"), effective_from__lte=month).order_by("-effective_from")
    total = rows.annotate(sum=F("basic") + F("housing") + F("transport") + F("other")).values("sum")[:1]
    return Subquery(total, output_field=DecimalField(max_digits=12, decimal_places=2))


def _sum(rows, group, field):
    money = DecimalField(max_digits=12, decimal_places=2)
    total = rows.order_by().values(group).annotate(sum=Sum(field)).values("sum")
    return Coalesce(Subquery(total, output_field=money), ZERO, output_field=money)


def with_money(employees):
    """Adds the salary of this month and what is left of the advances."""
    paid = Advance.objects.filter(employee=OuterRef("pk"), status=Asked.PAID)
    back = Repayment.objects.filter(advance__employee=OuterRef("pk"))
    return employees.annotate(
        salary=_salary_total(dashboard_today()),
        owes=_sum(paid, "employee", "amount") - _sum(back, "advance__employee", "amount"),
    )


def still_working(day):
    """Also someone who starts later: they are not gone."""
    return Q(left_on=None) | Q(left_on__gte=day)


def last_payroll(employee):
    """The last month this employee has an approved payroll for."""
    lines = employee.payroll_lines.filter(run__status__in=DONE_RUNS).order_by("-run__month")
    return lines.values_list("run__month", flat=True).first()


@transaction.atomic
def set_salary(employee, user, effective_from, **parts) -> Salary:
    """The salary from a month on. A month that has an approved payroll does not change any more."""
    employee = lock_by_id(Employee, employee.pk)
    last = last_payroll(employee)
    if last and effective_from <= last:
        raise ValidationError({"effective_from": f"The payroll of {last:%Y-%m} is approved. Choose a later month."})
    salary, _ = Salary.objects.update_or_create(
        employee=employee,
        effective_from=effective_from,
        defaults={**parts, "updated_by": user},
        create_defaults={**parts, "created_by": user},
    )
    return salary


@transaction.atomic
def delete_salary(salary):
    last = last_payroll(salary.employee)
    if last and last >= salary.effective_from:
        raise ValidationError("A payroll was approved with this salary, so it stays.")
    salary.delete()


def check_leaving(employee, left_on):
    """The last day of work cannot be in a month before one that was paid as worked."""
    last = left_on and last_payroll(employee)
    if last and month_end(left_on) < last:
        raise ValidationError({"left_on": f"The payroll of {last:%Y-%m} is approved for this employee."})


# ---------- Advances ----------


def with_balance(advances):
    back = _sum(Repayment.objects.filter(advance=OuterRef("pk")), "advance", "amount")
    return advances.annotate(repaid=back).annotate(balance=F("amount") - F("repaid"))


def _locked(model, pk, *statuses):
    row = lock_by_id(model, pk)
    if row.status not in statuses:
        raise Conflict("The document has changed. Refresh the page.")
    return row


def _cash_out(account, amount):
    """The account, locked, when it holds the amount."""
    money = lock_account(account)
    if amount > money.current_balance:
        raise ValidationError(f"The account has {money.current_balance}, which is less than this amount.")
    return money


def advance_asked(advance, user):
    approvers = people_who_may(advance.company, "payroll.advance.approve")
    tell(approvers, Kind.ADVANCE_ASKED, advance, actor=user, detail=advance.employee.name)


def _tell_payers(document, action, to_pay, approved, user, detail):
    """Whoever pays hears that it waits. Whoever wrote it hears that it was approved, once, when they do not pay."""
    payers = list(people_who_may(document.company, action, document.branch_id))
    tell(payers, to_pay, document, actor=user, detail=detail)
    if document.created_by not in payers:
        tell([document.created_by], approved, document, actor=user, detail=detail)


@transaction.atomic
def decide_advance(pk, user, *, approve, note="") -> Advance:
    advance = _locked(Advance, pk, Asked.REQUESTED)
    if not approve and not note:
        raise ValidationError({"reason": "Write the reason, so that the employee knows it."})
    advance.status = Asked.APPROVED if approve else Asked.REJECTED
    advance.decided_by, advance.decided_at, advance.decision_note = user, timezone.now(), note
    advance.save()
    settled(advance, Kind.ADVANCE_ASKED)
    if approve:
        _tell_payers(advance, "payroll.advance.pay", Kind.ADVANCE_TO_PAY, Kind.ADVANCE_APPROVED, user, advance.employee.name)
    else:
        tell([advance.created_by], Kind.ADVANCE_REJECTED, advance, actor=user, detail=note)
    return advance


@transaction.atomic
def pay_advance(pk, user, *, account, date) -> Advance:
    advance = _locked(Advance, pk, Asked.APPROVED)
    check_money_account(advance.company, account)
    money = _cash_out(account, advance.amount)
    about = f"{advance.employee.name}: advance {advance.number}"
    advance.journal_entry = write_entry(
        company=advance.company,
        branch=advance.branch,
        journal=money_journal(money),
        date=date,
        reference=advance.number,
        notes=about,
        lines=[
            Line(system_account(advance.company, "employee_advances"), advance.amount, about),
            Line(money, -advance.amount, about),
        ],
    )
    advance.status, advance.account, advance.paid_on, advance.paid_by = Asked.PAID, money, date, user
    advance.save()
    settled(advance, Kind.ADVANCE_TO_PAY)
    return advance


@transaction.atomic
def cancel_advance(pk, user, reason) -> Advance:
    advance = _locked(Advance, pk, Asked.REQUESTED, Asked.APPROVED, Asked.PAID)
    if advance.repayments.exists():
        raise ValidationError("Part of this advance was paid back, so it cannot be cancelled.")
    if advance.status == Asked.PAID:
        _reverse(advance.journal_entry, advance.number, reason)
    _mark_cancelled(advance, user, reason)
    settled(advance, Kind.ADVANCE_ASKED, Kind.ADVANCE_TO_PAY)
    return advance


def _reverse(entry, number, reason):
    reverse_entry(entry, reference=f"REV-{number}", notes=f"Reversal of {number}: {reason}".rstrip(": "))


def _mark_cancelled(document, user, reason):
    document.status = "cancelled"
    document.cancelled_by, document.cancelled_at, document.cancellation_reason = user, timezone.now(), reason
    document.save()


def _balance(advance):
    return advance.amount - (advance.repayments.aggregate(sum=Sum("amount"))["sum"] or ZERO)


@transaction.atomic
def repay_in_cash(pk, user, *, account, date, amount) -> Repayment:
    advance = _locked(Advance, pk, Asked.PAID)
    check_money_account(advance.company, account)
    if amount > _balance(advance):
        raise ValidationError({"amount": f"Only {_balance(advance)} of this advance is left."})
    if date < advance.paid_on:
        raise ValidationError({"date": "This is before the advance was paid."})
    money, about = lock_account(account), f"{advance.employee.name}: repayment of {advance.number}"
    entry = write_entry(
        company=advance.company,
        branch=advance.branch,
        journal=money_journal(money),
        date=date,
        reference=advance.number,
        notes=about,
        lines=[
            Line(money, amount, about),
            Line(system_account(advance.company, "employee_advances"), -amount, about),
        ],
    )
    return Repayment.objects.create(
        advance=advance, amount=amount, date=date, account=money, journal_entry=entry, created_by=user
    )


@transaction.atomic
def cancel_repayment(pk, repayment_id):
    advance = _locked(Advance, pk, Asked.PAID)
    repayment = advance.repayments.filter(pk=repayment_id).first()
    if repayment is None:
        raise Conflict("The document has changed. Refresh the page.")
    if repayment.journal_entry is None:
        raise ValidationError("This instalment came from a payroll. Cancel the payroll to take it back.")
    _reverse(repayment.journal_entry, advance.number, "")
    repayment.delete()


# ---------- The monthly payroll ----------


def open_advances(employees, month, *, lock=False):
    """{employee id: paid advances with something left that are due by `month`}, the oldest first."""
    rows = Advance.objects.filter(employee__in=employees, status=Asked.PAID)
    if lock:
        # Locked apart from the sum, which PostgreSQL does not lock.
        list(rows.select_for_update(no_key=True).order_by("pk").values_list("pk"))
    open_ones = defaultdict(list)
    for advance in with_balance(rows).filter(balance__gt=0).order_by("paid_on", "number"):
        open_ones[advance.employee_id].append(advance)
    return open_ones


def _instalments(employee, advances, month):
    """What the payroll of `month` should take back. The last month takes all that is left."""
    if employee.left_on and employee.left_on <= month_end(month):
        return sum((a.balance for a in advances), ZERO)
    return sum((min(a.instalment, a.balance) for a in advances if a.first_month <= month), ZERO)


def _staff(run_company, branch, month):
    """Everyone who worked in the branch in this month and has no payroll of it elsewhere."""
    elsewhere = PayrollLine.objects.filter(run__month=month, employee__company=run_company).exclude(
        run__status=Run.CANCELLED
    )
    return (
        Employee.objects.filter(branch=branch, hired_on__lte=month_end(month))
        .filter(Q(left_on=None) | Q(left_on__gte=month))
        .exclude(pk__in=elsewhere.exclude(run__branch=branch).values("employee"))
        .annotate(salary_now=_salary_total(month))
    )


def missing_salaries(run):
    """Names that belong in this payroll and have no salary yet."""
    return list(_staff(run.company, run.branch, run.month).filter(salary_now=None).values("id", "name"))


@transaction.atomic
def start_run(user, *, branch, month, notes="") -> PayrollRun:
    Company.objects.select_for_update(no_key=True).get(pk=user.company_id)
    if month > dashboard_today():
        raise ValidationError({"month": "This month has not started yet."})
    if PayrollRun.objects.filter(branch=branch, month=month).exclude(status=Run.CANCELLED).exists():
        raise ValidationError({"month": "This branch has a payroll for this month already."})
    run = PayrollRun.objects.create(company=user.company, branch=branch, month=month, notes=notes, created_by=user)
    _fill(run)
    if not run.lines.exists():
        raise ValidationError({"branch": "No employee with a salary worked in this branch in this month."})
    return run


def _fill(run):
    """Makes the lines from the employees as they are now, and keeps what was typed."""
    typed = {line.employee_id: line for line in run.lines.all()}
    staff = list(_staff(run.company, run.branch, run.month).exclude(salary_now=None))
    salaries = {
        s.employee_id: s
        for s in Salary.objects.filter(employee__in=staff, effective_from__lte=run.month).order_by("effective_from")
    }
    advances = open_advances(staff, run.month)
    run.lines.all().delete()
    lines = []
    for employee in staff:
        old, salary = typed.get(employee.pk), salaries[employee.pk]
        line = PayrollLine(run=run, employee=employee, **{part: getattr(salary, part) for part in PARTS})
        line.days = days_worked(employee, run.month)
        for field in ("addition", "addition_note", "deduction", "deduction_note"):
            setattr(line, field, getattr(old, field) if old else PayrollLine._meta.get_field(field).get_default())
        line.work_out()
        # An instalment never takes more than the salary has.
        line.advance = max(min(_instalments(employee, advances[employee.pk], run.month), line.net), ZERO)
        lines.append(line.work_out())
    PayrollLine.objects.bulk_create(lines)


@transaction.atomic
def refresh_run(pk) -> PayrollRun:
    run = _locked(PayrollRun, pk, Run.DRAFT)
    _fill(run)
    return run


@transaction.atomic
def write_lines(pk, changes, notes=None) -> PayrollRun:
    """`changes`: dicts with the id of a line and the fields to change."""
    run = _locked(PayrollRun, pk, Run.DRAFT)
    lines = {line.pk: line for line in run.lines.select_related("employee")}
    for change in changes:
        line = lines.get(change.pop("id"))
        if line is None:
            raise Conflict("The document has changed. Refresh the page.")
        for field, value in change.items():
            setattr(line, field, value)
        _check_line(line.work_out())
        line.save()
    _check_advances(run, lines.values())
    if notes is not None:
        run.notes = notes
        run.save(update_fields=["notes", "updated_at"])
    return run


def _check_line(line):
    name = line.employee.name
    for amount, note in ((line.addition, line.addition_note), (line.deduction, line.deduction_note)):
        if amount and not note.strip():
            raise ValidationError(f"{name}: write what the addition or the deduction is for.")
    if line.net < 0:
        raise ValidationError(f"{name}: the deductions are more than the salary.")


def _check_advances(run, lines, *, lock=False):
    """Refuses to take back more than an employee owes, and returns the open advances."""
    owed = open_advances([line.employee_id for line in lines], run.month, lock=lock)
    for line in lines:
        left = sum((a.balance for a in owed[line.employee_id]), ZERO)
        if line.advance > left:
            raise ValidationError(f"{line.employee.name}: only {left} of the advances is left.")
    return owed


def _about(run):
    return f"{run.month:%Y-%m}, {run.branch.name}"


@transaction.atomic
def submit_run(pk, user) -> PayrollRun:
    run = _locked(PayrollRun, pk, Run.DRAFT)
    run.status, run.submitted_by, run.submitted_at, run.returned_note = Run.SUBMITTED, user, timezone.now(), ""
    run.save()
    tell(people_who_may(run.company, "payroll.run.approve"), Kind.PAYROLL_SENT, run, actor=user, detail=_about(run))
    return run


@transaction.atomic
def return_run(pk, user, reason) -> PayrollRun:
    """Back to whoever wrote it, with what to change."""
    run = _locked(PayrollRun, pk, Run.SUBMITTED)
    run.status, run.returned_note = Run.DRAFT, reason
    run.save()
    settled(run, Kind.PAYROLL_SENT)
    tell([run.created_by, run.submitted_by], Kind.PAYROLL_RETURNED, run, actor=user, detail=reason)
    return run


def totals(lines):
    sums = lines.aggregate(**{f: Sum(f) for f in ("due", "addition", "deduction", "advance", "net")})
    return {name: value or ZERO for name, value in sums.items()}


@transaction.atomic
def approve_run(pk, user) -> PayrollRun:
    """The month becomes an expense and a debt to the employees, and the instalments come off their advances."""
    run = _locked(PayrollRun, pk, *OPEN_RUNS)
    company = run.company
    lines = list(run.lines.select_related("employee"))
    if not lines:
        raise ValidationError("This payroll has no employees.")
    for line in lines:
        _check_line(line)
    owed = _check_advances(run, lines, lock=True)
    date = min(month_end(run.month), dashboard_today())
    sums, about = totals(run.lines), f"Salaries of {run.month:%Y-%m}, {run.branch.name}"
    run.journal_entry = write_entry(
        company=company,
        branch=run.branch,
        journal=journal(company, "GEN"),
        date=date,
        reference=run.number,
        notes=run.notes or about,
        lines=[
            Line(system_account(company, "salaries"), sums["due"] + sums["addition"] - sums["deduction"], about),
            Line(system_account(company, "salaries_payable"), -sums["net"], about),
            *([Line(system_account(company, "employee_advances"), -sums["advance"], about)] if sums["advance"] else []),
        ],
    )
    for line in lines:
        left = line.advance
        for advance in owed[line.employee_id]:
            part = min(left, advance.balance)
            if part:
                Repayment.objects.create(advance=advance, amount=part, date=date, line=line, created_by=user)
                left -= part
    run.status, run.approved_by, run.approved_at = Run.APPROVED, user, timezone.now()
    run.save()
    settled(run, Kind.PAYROLL_SENT)
    _tell_payers(run, "payroll.run.pay", Kind.PAYROLL_TO_PAY, Kind.PAYROLL_APPROVED, user, _about(run))
    return run


@transaction.atomic
def pay_run(pk, user, *, account, date) -> PayrollRun:
    run = _locked(PayrollRun, pk, Run.APPROVED)
    check_money_account(run.company, account)
    if date < run.journal_entry.date:
        raise ValidationError({"date": f"The salaries were due on {run.journal_entry.date}. Choose this day or a later one."})
    net, about = totals(run.lines)["net"], f"Salaries of {run.month:%Y-%m}, {run.branch.name}"
    money = _cash_out(account, net)
    run.payment_entry = write_entry(
        company=run.company,
        branch=run.branch,
        journal=money_journal(money),
        date=date,
        reference=run.number,
        notes=about,
        lines=[Line(system_account(run.company, "salaries_payable"), net, about), Line(money, -net, about)],
    )
    run.status, run.account, run.paid_on, run.paid_by = Run.PAID, money, date, user
    run.save()
    settled(run, Kind.PAYROLL_TO_PAY)
    return run


@transaction.atomic
def cancel_payment(pk, reason) -> PayrollRun:
    """The money came back or left the wrong account: the payroll waits to be paid again."""
    run = _locked(PayrollRun, pk, Run.PAID)
    _reverse(run.payment_entry, run.number, reason)
    run.status = Run.APPROVED
    run.payment_entry = run.account = run.paid_on = run.paid_by = None
    run.save()
    return run


@transaction.atomic
def cancel_run(pk, user, reason) -> PayrollRun:
    run = _locked(PayrollRun, pk, Run.APPROVED)
    later = Repayment.objects.filter(
        advance__in=Advance.objects.filter(repayments__line__run=run), line__run__month__gt=run.month
    )
    if later.exists():
        raise ValidationError("A later payroll took instalments of the same advances. Cancel that one first.")
    Repayment.objects.filter(line__run=run).delete()
    _reverse(run.journal_entry, run.number, reason)
    _mark_cancelled(run, user, reason)
    settled(run, Kind.PAYROLL_TO_PAY)
    return run


def warnings(line):
    """
    Limits of the Saudi labour law that a payroll goes over. The page shows them and nothing is refused, because
    written consent, or the court, may allow more: articles 92 (loans, a tenth of the wage) and 93 (half of it).
    """
    if not line.run.company.in_saudi:
        return []
    found = []
    if line.advance > line.due * TENTH:
        found.append("loan_over_tenth")
    if line.deduction + line.advance > (line.due + line.addition) * HALF:
        found.append("over_half")
    return found


# ---------- Reading ----------


def waiting(user) -> dict:
    """What waits for this user: to approve, and to pay. `None` for a step that is not theirs."""

    def mine(model, status, action):
        if not has_erp_action_permission(user, action):
            return None
        rows = model.objects.filter(company=user.company, status=status)
        return scope_queryset_to_user_branch(rows, user, "branch_id").count()

    return {
        "advances_to_approve": mine(Advance, Asked.REQUESTED, "payroll.advance.approve"),
        "advances_to_pay": mine(Advance, Asked.APPROVED, "payroll.advance.pay"),
        "runs_to_approve": mine(PayrollRun, Run.SUBMITTED, "payroll.run.approve"),
        "runs_to_pay": mine(PayrollRun, Run.APPROVED, "payroll.run.pay"),
    }


def summary(user) -> dict:
    """This month: how many people, what they earn, where the payroll of each branch stands, and the last 12 months."""
    company, today = user.company, dashboard_today()
    month = today.replace(day=1)
    scoped = lambda rows: scope_queryset_to_user_branch(rows.filter(company=company), user, "branch_id")  # noqa: E731
    staff = with_money(scoped(Employee.objects.all()).filter(still_working(today), hired_on__lte=today))
    people = list(staff.values_list("branch_id", "branch__name", "salary"))
    runs = {run.branch_id: run for run in scoped(PayrollRun.objects.filter(month=month)).exclude(status=Run.CANCELLED)}
    branches = {}
    for branch, name, salary in people:
        row = branches.setdefault(branch, {"branch": branch, "name": name, "employees": 0, "salaries": ZERO, "run": None})
        row["employees"] += 1
        row["salaries"] += salary or ZERO
    for branch, run in runs.items():
        row = branches.setdefault(
            branch, {"branch": branch, "name": run.branch.name, "employees": 0, "salaries": ZERO, "run": None}
        )
        row["run"] = {"id": run.pk, "number": run.number, "status": run.status, "net": totals(run.lines)["net"]}
    months = [month]
    while len(months) < 12:
        months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
    done = scoped(PayrollRun.objects.filter(status__in=DONE_RUNS, month__gte=months[0]))
    costs = {
        row["month"]: row
        for row in done.order_by().values("month").annotate(
            cost=Sum(F("lines__due") + F("lines__addition") - F("lines__deduction")), net=Sum("lines__net")
        )
    }
    unpaid = with_balance(scoped(Advance.objects.filter(status=Asked.PAID))).filter(balance__gt=0)
    owed = unpaid.aggregate(sum=Sum("balance"))["sum"] or ZERO
    return {
        "as_of": today,
        "month": month,
        "employees": len(people),
        "without_salary": sum(1 for person in people if person[2] is None),
        "salaries": sum((person[2] or ZERO for person in people), ZERO),
        "branches": sorted(branches.values(), key=lambda row: row["name"]),
        "months": [
            {"month": m, "cost": costs.get(m, {}).get("cost") or ZERO, "net": costs.get(m, {}).get("net") or ZERO}
            for m in months
        ],
        "advances": {"left": owed, "count": unpaid.count()},
        "waiting": waiting(user),
    }


def books_difference(company):
    """The advances account less what the advances say. Zero when both agree."""
    account = Account.objects.filter(company=company, system_role="employee_advances", is_deleted=False).first()
    owed = with_balance(Advance.objects.filter(company=company, status=Asked.PAID)).aggregate(sum=Sum("balance"))["sum"]
    return (account.current_balance if account else ZERO) - (owed or ZERO)
