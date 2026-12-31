"""
Requests to move stock between two warehouses.

A sales user asks, and the keeper of the warehouse that gives the stock approves or rejects. An inventory manager or a
company admin can decide in the keeper's place. Whoever may decide does not ask: their request is carried out at once.
"""

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.core.api.exceptions import Conflict
from apps.core.services.locks import lock_by_id
from apps.inventory.models import Product, StockTransaction, TransferRequest, TransferRequestLine
from apps.notifications.services import Kind, people_who_may, settled, tell
from apps.users.roles import (
    branch_filter_q,
    has_company_wide_access,
    has_erp_action_permission,
    user_can_access_branch_id,
)

from .stock_service import StockService

DECIDE = "inventory.transfer_request.decide"
Status = TransferRequest.Status


def visible_to(user):
    """The requests of the user's branch, those they made, and those of a warehouse they keep."""
    requests = TransferRequest.objects.filter(company=user.company)
    if has_company_wide_access(user):
        return requests
    mine = Q(requested_by=user) | Q(source_warehouse__keeper=user)
    if user.branch_id:
        mine |= Q(source_warehouse__branch=user.branch_id) | Q(destination_warehouse__branch=user.branch_id)
    return requests.filter(mine)


def waiting_for(user):
    """The requests that this user may decide now."""
    decides = Q(source_warehouse__keeper=user)
    if has_erp_action_permission(user, DECIDE):
        decides |= branch_filter_q(user, "source_warehouse__branch_id")
    return TransferRequest.objects.filter(decides, company=user.company, status=Status.PENDING).exclude(
        requested_by=user
    )


def may_decide_for(user, warehouse) -> bool:
    if warehouse.keeper_id == user.pk:
        return True
    return has_erp_action_permission(user, DECIDE) and user_can_access_branch_id(user, warehouse.branch_id)


def can_decide(user, request) -> bool:
    return (
        request.status == Status.PENDING
        and request.requested_by_id != user.pk
        and may_decide_for(user, request.source_warehouse)
    )


def can_withdraw(user, request) -> bool:
    return request.status == Status.PENDING and request.requested_by_id == user.pk


@transaction.atomic
def create_request(user, *, source_warehouse, destination_warehouse, lines, notes="") -> TransferRequest:
    own = may_decide_for(user, source_warehouse)
    if source_warehouse == destination_warehouse:
        raise ValidationError({"destination_warehouse": ["Choose two different warehouses."]})
    if not own and not any(
        user_can_access_branch_id(user, w.branch_id) for w in (source_warehouse, destination_warehouse)
    ):
        raise ValidationError({"destination_warehouse": ["One of the two warehouses must be in your branch."]})
    products = _products(user.company, [line["product"] for line in lines])
    request = TransferRequest.objects.create(
        company=user.company,
        source_warehouse=source_warehouse,
        destination_warehouse=destination_warehouse,
        notes=notes,
        requested_by=user,
        created_by=user,
    )
    TransferRequestLine.objects.bulk_create(
        TransferRequestLine(
            request=request, position=position, product=products[line["product"]], quantity=line["quantity"], lots=line.get("lots", [])
        )
        for position, line in enumerate(lines, start=1)
    )
    if own:
        _carry_out(request, user)
    else:
        deciders = [*people_who_may(user.company, DECIDE, source_warehouse.branch_id), source_warehouse.keeper]
        tell(deciders, Kind.TRANSFER_ASKED, request, actor=user, detail=destination_warehouse.name)
    return request


@transaction.atomic
def approve(pk, user, named=None) -> None:
    """`named`: {line id: serial numbers or batches}, from whoever takes the goods off the shelf."""
    request = _to_decide(pk, user)
    for line in request.lines.filter(pk__in=named or {}):
        line.lots = named[line.pk]
        line.save(update_fields=["lots"])
    _carry_out(request, user)


@transaction.atomic
def reject(pk, user, reason) -> None:
    request = _to_decide(pk, user)
    request.reason = reason
    _close(request, Status.REJECTED, user)


@transaction.atomic
def withdraw(pk, user) -> None:
    request = _locked(pk)
    if request.requested_by_id != user.pk:
        raise PermissionDenied("Only the user who asked can withdraw a request.")
    _close(request, Status.WITHDRAWN, user)


def _products(company, ids) -> dict:
    if len(set(ids)) != len(ids):
        raise ValidationError({"lines": ["The same product is there twice."]})
    products = Product.objects.filter(company=company, is_active=True).in_bulk(ids)
    for pk in ids:
        if pk not in products:
            raise ValidationError({"lines": [f"Invalid pk '{pk}' - object does not exist."]})
        if products[pk].product_type == "service":
            raise ValidationError({"lines": [f"'{products[pk].name}' is a service and is not kept in stock."]})
    return products


def _locked(pk) -> TransferRequest:
    request = lock_by_id(TransferRequest, pk)
    if request.status != Status.PENDING:
        raise Conflict()
    return request


def _to_decide(pk, user) -> TransferRequest:
    request = _locked(pk)
    if not can_decide(user, request):
        raise PermissionDenied("Only the keeper of the source warehouse or an inventory manager can decide.")
    return request


def _carry_out(request, user) -> None:
    """Moves the stock with a posted transfer. When the warehouse has too little, nothing is saved."""
    from apps.core.services.dashboard import dashboard_today  # it counts the waiting requests, so it imports this module

    transfer = StockTransaction.objects.create(
        company=request.company,
        transaction_type="TRANSFER",
        source_warehouse=request.source_warehouse,
        destination_warehouse=request.destination_warehouse,
        date=dashboard_today(),
        reference=request.number,
        notes=request.notes,
        created_by=user,
    )
    for line in request.lines.select_related("product"):
        StockService.create_movement(transfer, line.product, line.quantity, lots=line.lots)
    try:
        StockService.post_transaction(transfer, user=user)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc
    request.transfer = transfer
    _close(request, Status.APPROVED, user)


def _close(request, status, user) -> None:
    request.status, request.decided_by, request.decided_at = status, user, timezone.now()
    request.save(update_fields=["status", "decided_by", "decided_at", "reason", "transfer", "updated_at"])
    settled(request, Kind.TRANSFER_ASKED)
    if status in (Status.APPROVED, Status.REJECTED):
        kind = Kind.TRANSFER_APPROVED if status == Status.APPROVED else Kind.TRANSFER_REJECTED
        tell([request.requested_by], kind, request, actor=user, detail=request.reason)
