"""Cost centers (FEAT-008, ADR-0027): which one a journal line belongs to, and what each of them earned and cost."""

from collections import defaultdict
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db.models import Count, DecimalField, F, Q, Sum
from django.db.models.functions import Coalesce

from apps.accounting.models import Account, CostCenter, JournalItem

ZERO = Decimal("0.00")
# In a filter: the lines that belong to no center.
NONE = "none"
MOST_LEVELS = 20


def charge(entry, center):
    """The whole entry of a document belongs to the center of the document. Before the entry is posted."""
    if center is not None:
        entry.items.update(cost_center=center)
    check(entry)


def check(entry):
    """
    Refuses a line without a center on an account for which the company asks for one. An old or a payroll line is
    corrected with an entry that only takes out of what the account has without a center, and gives it to a center.
    """
    sums = entry.items.filter(account__requires_cost_center=True).order_by().values("account", "account__name")
    sums = sums.annotate(
        lines=Count("pk", filter=Q(cost_center=None)),
        without=_net(Q(cost_center=None)),
        given=_net(Q(cost_center__isnull=False)),
    )
    for account in sums:
        if account["lines"] and not _corrects(account):
            raise ValidationError(f"The account '{account['account__name']}' needs a cost center.")


def _corrects(account) -> bool:
    without, given = account["without"], account["given"]
    if not (without * given < 0 and abs(without) <= abs(given)):
        return False
    # Locked, so that two corrections at the same moment do not take the same amount out twice.
    Account.objects.select_for_update(no_key=True).get(pk=account["account"])
    posted = JournalItem.objects.filter(account=account["account"], cost_center=None, entry__status="posted", entry__is_deleted=False)
    there = posted.aggregate(net=_net())["net"]
    return without * there < 0 and abs(without) <= abs(there)


def _net(which=None):
    return Coalesce(Sum(F("debit") - F("credit"), filter=which), ZERO, output_field=DecimalField(max_digits=20, decimal_places=2))


def is_asked_for(company) -> bool:
    """By an account that something can be posted to."""
    return Account.objects.filter(company=company, requires_cost_center=True, is_postable=True, is_active=True, is_deleted=False).exists()


def has_open(company, without=None) -> bool:
    return CostCenter.objects.filter(company=company, is_active=True).exclude(pk=without).exists()


def depth_under(parent, center=None) -> int:
    """How many levels the tree has where `center`, with everything under it, is put under `parent`."""
    above = dict(CostCenter.objects.filter(company=parent.company_id).values_list("pk", "parent_id"))

    def levels_up(pk, top=None):
        count = 0
        while pk is not None and pk != top and count <= len(above):
            pk, count = above.get(pk), count + 1
        return count

    below = max((levels_up(pk, center.pk) for pk in with_children(center)), default=0) if center else 0
    return levels_up(parent.pk) + 1 + below


def with_children(center) -> set:
    """The ids of the center and of everything under it."""
    under = defaultdict(list)
    for pk, parent in CostCenter.objects.filter(company=center.company_id).values_list("pk", "parent_id"):
        under[parent].append(pk)
    found, waiting = set(), [center.pk]
    while waiting:
        pk = waiting.pop()
        if pk not in found:
            found.add(pk)
            waiting += under[pk]
    return found


def lines_of(center) -> Q:
    """For a query of journal lines. `None`: all of them. `NONE`: those without a center."""
    if center is None:
        return Q()
    return Q(cost_center=None) if center == NONE else Q(cost_center__in=with_children(center))


def report(company, start_date=None, end_date=None, branch=None) -> dict:
    """
    What each center earned and cost. `own` is what was charged to the center itself, `total` adds those under it.
    All of `own` and the lines without a center add up to the income statement of the same days.
    """
    from apps.accounting.services.reports import FinancialReportService

    sums = defaultdict(lambda: {"income": ZERO, "expenses": ZERO})
    items = FinancialReportService.posted_items(("income", "expense"), company, start_date, end_date, branch)
    for row in items.values("cost_center", "account__account_type").annotate(d=Sum("debit"), c=Sum("credit")).order_by():
        if row["account__account_type"] == "income":
            sums[row["cost_center"]]["income"] += row["c"] - row["d"]
        else:
            sums[row["cost_center"]]["expenses"] += row["d"] - row["c"]

    centers = list(CostCenter.objects.filter(company=company).order_by("code", "pk"))
    known = {center.pk for center in centers}
    under = defaultdict(list)
    for center in centers:
        under[center.parent_id if center.parent_id in known else None].append(center)

    rows = []

    def add(center, level):
        """Writes the center and what is under it, in the order of the tree. Returns its total."""
        row = {"id": center.pk, "code": center.code, "name": center.name, "level": level, "is_active": center.is_active}
        rows.append(row)
        own, total = sums[center.pk], dict(sums[center.pk])
        first_child = len(rows)
        for child in under[center.pk]:
            part = add(child, level + 1)
            total = {name: total[name] + part[name] for name in total}
        # A closed center is shown for as long as it, or one under it, has figures.
        shown = center.is_active or any(own.values()) or any(child["shown"] for child in rows[first_child:])
        row.update(own=_with_net(own), total=_with_net(total), shown=shown)
        return total

    everything = {"income": ZERO, "expenses": ZERO}
    for center in under[None]:
        part = add(center, 0)
        everything = {name: everything[name] + part[name] for name in everything}
    without = sums[None]
    return {
        "start_date": start_date,
        "end_date": end_date,
        "rows": [row for row in rows if row["shown"]],
        "without_center": _with_net(without),
        "total": _with_net({name: everything[name] + without[name] for name in everything}),
    }


def _with_net(sums) -> dict:
    return {**sums, "net": sums["income"] - sums["expenses"]}
