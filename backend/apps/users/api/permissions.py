from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS, BasePermission

from apps.users.roles import (
    can_manage_users,
    has_company_wide_access,
    has_erp_action_permission,
    is_system_admin,
    user_can_access_branch_object,
)


def report_branch(user):
    """Branch to restrict report data to, or None for company-wide users.

    Report services read None as "the whole company", so a user who is neither
    company-wide nor assigned to a branch must be refused here (F-20).
    """
    if has_company_wide_access(user):
        return None
    if not user.branch_id:
        raise PermissionDenied("A branch must be assigned to view branch-scoped reports.")
    return user.branch


class IsCompanyMember(BasePermission):
    message = "Authenticated user must belong to a company."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.company_id)

    def has_object_permission(self, request, view, obj):
        obj_company_id = getattr(obj, "company_id", None)

        if obj_company_id is None and hasattr(obj, "company"):
            obj_company_id = getattr(obj.company, "id", None)

        if obj_company_id is None and hasattr(obj, "invoice"):
            obj_company_id = getattr(obj.invoice, "company_id", None)

        if obj_company_id is None and hasattr(obj, "transaction"):
            obj_company_id = getattr(obj.transaction, "company_id", None)

        return obj_company_id is None or obj_company_id == request.user.company_id


class HasBranchAccess(BasePermission):
    message = "User does not have access to this branch."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.company_id)

    def has_object_permission(self, request, view, obj):
        user = request.user
        if has_company_wide_access(user):
            return True

        return user_can_access_branch_object(user, obj)


class HasERPActionPermission(BasePermission):
    action = None
    message = "User does not have permission to perform this ERP action."

    def has_permission(self, request, view):
        return has_erp_action_permission(request.user, self.action)


class HasERPResourcePermission(BasePermission):
    """Role check for reading and writing the resource of a ViewSet.

    The view names its resource in `erp_resource` (a key of the resources in
    users/roles.py). A view over document lines sets `erp_lines = True`, so
    every write counts as an edit of the document. A custom action that writes
    (post, cancel, allocate) has its own permission class, or is named with its
    verb in `erp_verbs`; one that reads is a view of the resource.
    """

    message = HasERPActionPermission.message
    write_verbs = {"create": "create", "update": "edit", "partial_update": "edit", "destroy": "delete"}

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            verb = "view"
        elif view.action in self.write_verbs:
            verb = "edit" if getattr(view, "erp_lines", False) else self.write_verbs[view.action]
        elif view.action in getattr(view, "erp_verbs", {}):
            verb = view.erp_verbs[view.action]
        else:
            return True
        return has_erp_action_permission(request.user, f"{view.erp_resource}.{verb}")


class CanPostSalesInvoice(HasERPActionPermission):
    action = "sales.invoice.post"


class CanCancelSalesInvoice(HasERPActionPermission):
    action = "sales.invoice.cancel"


class CanPostPurchaseInvoice(HasERPActionPermission):
    action = "purchases.invoice.post"


class CanCancelPurchaseInvoice(HasERPActionPermission):
    action = "purchases.invoice.cancel"


class CanPostPayment(HasERPActionPermission):
    action = "accounting.payment.post"


class CanCancelPayment(HasERPActionPermission):
    action = "accounting.payment.cancel"


class CanAllocatePayment(HasERPActionPermission):
    action = "accounting.payment.allocate"


class CanPostStockTransaction(HasERPActionPermission):
    action = "inventory.stock_transaction.post"


class CanViewAccountingReports(HasERPActionPermission):
    action = "accounting.reports.view"


class CanViewStockBalances(HasERPActionPermission):
    action = "inventory.stock_balance.view"


class CanViewStockTransactions(HasERPActionPermission):
    action = "inventory.stock_transaction.view"


class CanViewCompany(HasERPActionPermission):
    action = "core.company.view"


class CanEditCompany(HasERPActionPermission):
    action = "core.company.edit"


class CanViewDashboardSummary(HasERPActionPermission):
    action = "dashboard.summary.view"


class CanManageUsers(BasePermission):
    """System admins manage every user; company admins only their company's
    users, excluding superusers and system admins."""

    message = "Only system or company administrators can manage users."

    def has_permission(self, request, view):
        return can_manage_users(request.user)

    def has_object_permission(self, request, view, obj):
        user = request.user
        if is_system_admin(user):
            return True
        if obj.is_superuser or obj.user_type == "system_admin":
            return False
        return obj.company_id == user.company_id
