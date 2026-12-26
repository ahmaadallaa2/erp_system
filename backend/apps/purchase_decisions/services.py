"""The steps of a purchase decision. Each one locks the decision, so two people cannot take the same step."""

from collections.abc import Mapping
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from apps.core.models import Sequence
from apps.inventory.models import Product

from . import conf
from .engine.demand import HISTORY_DAYS, seed_for
from .engine.proposal import propose
from .engine.scenarios import Scenario, simulate
from .engine.types import Day, Item, Range, Request
from .history import read_history, stock_at_end_of_days
from .models import DecisionLine, Proposal, PurchaseDecision

Status = PurchaseDecision.Status
MAX_LINES = 50


class Conflict(APIException):
    status_code = 409
    default_detail = "The decision changed meanwhile. Read it again."
    default_code = "conflict"


# ---------------------------------------------------------------- step 1: the inputs


@transaction.atomic
def create_decision(user, *, warehouse, budget, start_date, end_date, lines) -> PurchaseDecision:
    today = conf.today()
    if start_date < today:
        raise ValidationError({"start_date": [f"The period starts in the past. Today is {today}."]})
    if end_date < start_date:
        raise ValidationError({"end_date": ["The period ends before it starts."]})
    if (end_date - today).days >= HISTORY_DAYS:
        # Not further ahead than the sales it is based on, and not longer than a request can calculate.
        latest = today + timedelta(days=HISTORY_DAYS - 1)
        raise ValidationError({"end_date": [f"The period must end within 26 weeks, by {latest}."]})
    products = _products(user.company, [line["product"] for line in lines])
    past = read_history(warehouse, list(products), today)
    decision = PurchaseDecision.objects.create(
        company=user.company,
        branch=warehouse.branch,
        warehouse=warehouse,
        number=Sequence.next_number(f"purchase_decision_comp_{user.company_id}", prefix="PD-", padding=5),
        budget=budget,
        as_of=today,
        start_date=start_date,
        end_date=end_date,
        created_by=user,
    )
    DecisionLine.objects.bulk_create(
        DecisionLine(
            decision=decision,
            position=position,
            product=products[line["product"]],
            lead_time_days=line["lead_time_days"],
            minimum_order=line["minimum_order"],
            stock_now=past[line["product"]].stock_now,
            unit_cost=products[line["product"]].average_cost,
            history=[[str(day.sold), str(day.stock_at_end)] for day in past[line["product"]].days],
        )
        for position, line in enumerate(lines, start=1)
    )
    return decision


def _products(company, ids) -> dict:
    def refuse(message):
        raise ValidationError({"lines": [message]})

    if len(set(ids)) != len(ids):
        refuse("The same product is there twice.")
    products = Product.objects.in_bulk(ids)
    for pk in ids:
        product = products.get(pk)
        if not product or product.company_id != company.pk or not product.is_active:
            refuse(f"Invalid pk '{pk}' - object does not exist.")
        if product.product_type == "service":
            refuse(f"'{product.name}' is a service and is not kept in stock.")
        if product.average_cost <= 0:
            refuse(f"'{product.name}' has no average cost yet. Post a purchase of it first.")
    return products


# ---------------------------------------------------------------- steps 2 and 3: the owner's plan and the proposal


@transaction.atomic
def save_own_plan(pk, user, quantities) -> None:
    decision = _locked(pk, Status.AWAITING)
    lines = list(decision.lines.all())
    chosen = _quantities_within_budget(decision, lines, quantities)
    for line in lines:
        line.own_quantity = chosen[line.pk]
    DecisionLine.objects.bulk_update(lines, ["own_quantity"])
    decision.status = Status.PROPOSED
    decision.own_plan_saved_at = timezone.now()
    decision.save(update_fields=["status", "own_plan_saved_at"])
    _make_proposal(decision, lines, user, revision=1, owner_forecasts={}, system={})


@transaction.atomic
def recalculate(pk, user, *, revision, forecasts) -> None:
    decision = _locked(pk, Status.PROPOSED)
    current = _current(decision, revision)
    lines = list(decision.lines.all())
    changed = _by_line(lines, forecasts, "forecasts", "value")
    # Beside a forecast of the owner stands the one of the system that he changed. Each revision has its own seed, so a
    # new one would differ a little.
    system = {row["line"]: Decimal(row["system_forecast"]) for row in current.lines}
    owner = _owner_forecasts(current) | {str(line): value for line, value in changed.items()}
    owner = {line: value for line, value in owner.items() if value != system[line]}
    _make_proposal(decision, lines, user, revision=revision + 1, owner_forecasts=owner, system=system)


def _make_proposal(decision, lines, user, *, revision, owner_forecasts, system) -> None:
    request = _request(decision, lines, revision, owner_forecasts)
    result = propose(request)
    scenarios = simulate(
        request,
        {
            "proposal": {line.key: line.quantity for line in result.lines},
            "own": {str(line.pk): line.own_quantity for line in lines},
            "nothing": {},
        },
    )
    one_unit = _one_unit(lines)
    Proposal.objects.create(
        decision=decision,
        revision=revision,
        calculated_by=user,
        range_percent=result.range_percent,
        budget_used=result.budget_used,
        budget_left=result.budget_left,
        lines=[
            {
                "line": line.key,
                "forecast": _range(line.forecast),
                "forecast_source": line.forecast_source,
                "system_forecast": _text(
                    system.get(line.key, line.system_forecast)
                    if line.forecast_source == "owner"
                    else line.forecast.expected
                ),
                "quantity": _text(line.quantity),
                "total": _text(line.total),
                "reasons": list(line.reasons),
            }
            for line in result.lines
        ],
        scenarios=[_scenario(key, scenario, one_unit) for key, scenario in scenarios.items()],
    )


def _request(decision, lines, revision, owner_forecasts: Mapping[str, Decimal]) -> Request:
    return Request(
        items=[
            Item(
                key=str(line.pk),
                history=[Day(Decimal(sold), Decimal(stock)) for sold, stock in line.history],
                stock_now=line.stock_now,
                unit_cost=line.unit_cost,
                lead_time_days=line.lead_time_days,
                minimum_order=line.minimum_order,
                owner_forecast=owner_forecasts.get(str(line.pk)),
            )
            for line in lines
        ],
        budget=decision.budget,
        today=decision.as_of,
        start_date=decision.start_date,
        end_date=decision.end_date,
        seed=seed_for(decision.pk, revision),
    )


# ---------------------------------------------------------------- step 5: the decision


@transaction.atomic
def decide(pk, user, *, revision, action, reason="", quantities=None) -> None:
    decision = _locked(pk, Status.PROPOSED)
    current = _current(decision, revision)
    lines = list(decision.lines.all())
    scenarios = {scenario["key"]: scenario for scenario in current.scenarios}
    if action == "accept":
        decision.status, decision.expected = Status.ACCEPTED, scenarios["proposal"]
        chosen = {row["line"]: Decimal(row["quantity"]) for row in current.lines}
    elif action == "edit":
        edited = _quantities_within_budget(decision, lines, quantities)
        chosen = {str(line): units for line, units in edited.items()}
        request = _request(decision, lines, revision, _owner_forecasts(current))
        scenario = simulate(request, {"edited": chosen})["edited"]
        decision.status, decision.expected = Status.EDITED, _scenario("edited", scenario, _one_unit(lines))
    else:
        decision.status, decision.expected = Status.REJECTED, scenarios["nothing"]
        chosen = {}
    for line in lines:
        line.final_quantity = chosen.get(str(line.pk))
    DecisionLine.objects.bulk_update(lines, ["final_quantity"])
    decision.reason, decision.decided_at, decision.decided_by = reason, timezone.now(), user
    decision.save(update_fields=["status", "expected", "reason", "decided_at", "decided_by"])


# ---------------------------------------------------------------- step 6: the outcome


def outcome(decision) -> dict:
    """Read from the ERP each time, so a document that is posted late or cancelled is part of the answer."""
    if decision.status not in PurchaseDecision.FINAL:
        raise Conflict("Nothing is decided yet.")
    due = decision.end_date + timedelta(days=1)
    measured = conf.today() >= due
    lines = list(decision.lines.all())
    actual = _what_happened(decision, lines) if measured else {}
    expected = {row["line"]: row for row in decision.expected["lines"]}

    def total(name):
        return _measure(decision.expected[name], sum(row[name] for row in actual.values()) if measured else None)

    return {
        "state": "measured" if measured else "not_due",
        "measure_on": due,
        "measured_at": timezone.now() if measured else None,
        "basis": {"accepted": "proposal", "edited": "edited", "rejected": "nothing"}[decision.status],
        "days_out_of_stock": total("days_out_of_stock"),
        "stock_left": total("stock_left"),
        "cash_tied_up": total("cash_tied_up"),
        "lines": [
            {
                "line": line.pk,
                **{
                    name: _measure(expected[str(line.pk)][name], actual[line.pk][name] if measured else None)
                    for name in ("days_out_of_stock", "stock_left")
                },
            }
            for line in lines
        ],
    }


def _what_happened(decision, lines) -> dict:
    products = [line.product_id for line in lines]
    stock = stock_at_end_of_days(decision.warehouse, products, decision.start_date, decision.end_date)
    return {
        line.pk: {
            "days_out_of_stock": Decimal(sum(level <= 0 for level in stock[line.product_id])),
            "stock_left": stock[line.product_id][-1],
            "cash_tied_up": line.cost_of(stock[line.product_id][-1]),
        }
        for line in lines
    }


def _measure(expected, actual) -> dict:
    if expected is None or actual is None:  # no total for different units, or not measured yet
        return {"expected": expected, "actual": None, "position": None}
    low, high = Decimal(expected["low"]), Decimal(expected["high"])
    position = "below" if actual < low else "above" if actual > high else "within"
    return {"expected": expected, "actual": actual, "position": position}


# ---------------------------------------------------------------- shared


def _locked(pk, status) -> PurchaseDecision:
    decision = PurchaseDecision.objects.select_for_update().get(pk=pk)
    if decision.status != status:
        raise Conflict()
    return decision


def _current(decision, revision) -> Proposal:
    """The proposal, if it is the one the owner is looking at."""
    current = decision.proposals.first()
    if current.revision != revision:
        raise Conflict()
    return current


def _owner_forecasts(proposal) -> dict[str, Decimal]:
    return {r["line"]: Decimal(r["forecast"]["expected"]) for r in proposal.lines if r["forecast_source"] == "owner"}


def _by_line(lines, rows, field, name) -> dict:
    values = {row["line"]: row[name] for row in rows}
    if len(values) != len(rows) or not {line.pk for line in lines}.issuperset(values):
        raise ValidationError({field: ["A line is there twice or does not belong to this decision."]})
    return values


def _quantities_within_budget(decision, lines, rows) -> dict:
    values = _by_line(lines, rows, "lines", "quantity")
    if len(values) != len(lines):
        raise ValidationError({"lines": ["Give a quantity for every product. It may be zero."]})
    total = sum(line.cost_of(values[line.pk]) for line in lines)
    if total > decision.budget:
        raise ValidationError({"lines": [f"The quantities cost {total}, more than the budget of {decision.budget}."]})
    return values


def _one_unit(lines) -> bool:
    return len({line.product.unit_id for line in lines}) == 1


def _text(value: Decimal) -> str:
    return f"{value:.2f}"


def _range(value: Range) -> dict:
    return {"low": _text(value.low), "expected": _text(value.expected), "high": _text(value.high)}


def _scenario(key: str, scenario: Scenario, one_unit: bool) -> dict:
    return {
        "key": key,
        "days_out_of_stock": _range(scenario.days_out_of_stock),
        "stock_left": _range(scenario.stock_left) if one_unit else None,
        "cash_tied_up": _range(scenario.cash_tied_up),
        "lines": [
            {
                "line": line.key,
                "quantity": _text(line.quantity),
                "days_out_of_stock": _range(line.days_out_of_stock),
                "stock_left": _range(line.stock_left),
            }
            for line in scenario.lines
        ],
    }
