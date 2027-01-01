from django.apps import apps as global_apps
from django.contrib.auth.models import Group
from django.db import DEFAULT_DB_ALIAS
from django.db.models import Q


ROLE_COMPANY_ADMIN = "CompanyAdmin"
ROLE_BRANCH_MANAGER = "BranchManager"
ROLE_SALES_USER = "SalesUser"
ROLE_SALES_MANAGER = "SalesManager"
ROLE_PURCHASE_USER = "PurchaseUser"
ROLE_PURCHASE_MANAGER = "PurchaseManager"
ROLE_INVENTORY_USER = "InventoryUser"
ROLE_INVENTORY_MANAGER = "InventoryManager"
ROLE_ACCOUNTANT = "Accountant"
ROLE_ACCOUNTING_MANAGER = "AccountingManager"
ROLE_AUDITOR = "Auditor"
ROLE_AI_USER = "AIUser"
ROLE_AI_ADMIN = "AIAdmin"

COMPANY_WIDE_ROLES = {
    ROLE_COMPANY_ADMIN,
    ROLE_ACCOUNTING_MANAGER,
    ROLE_AUDITOR,
}


SYSTEM_ROLES = [
    ROLE_COMPANY_ADMIN,
    ROLE_BRANCH_MANAGER,
    ROLE_SALES_USER,
    ROLE_SALES_MANAGER,
    ROLE_PURCHASE_USER,
    ROLE_PURCHASE_MANAGER,
    ROLE_INVENTORY_USER,
    ROLE_INVENTORY_MANAGER,
    ROLE_ACCOUNTANT,
    ROLE_ACCOUNTING_MANAGER,
    ROLE_AUDITOR,
    ROLE_AI_USER,
    ROLE_AI_ADMIN,
]


ROLE_ACTIONS = {
    "sales.invoice.post": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    "sales.invoice.cancel": {
        ROLE_COMPANY_ADMIN,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTING_MANAGER,
    },
    "purchases.invoice.post": {ROLE_COMPANY_ADMIN, ROLE_PURCHASE_MANAGER},
    "purchases.invoice.cancel": {
        ROLE_COMPANY_ADMIN,
        ROLE_PURCHASE_MANAGER,
        ROLE_ACCOUNTING_MANAGER,
    },
    "accounting.payment.post": {
        ROLE_COMPANY_ADMIN,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
    },
    "accounting.payment.cancel": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.payment.allocate": {
        ROLE_COMPANY_ADMIN,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
    },
    "inventory.stock_transaction.post": {
        ROLE_COMPANY_ADMIN,
        ROLE_INVENTORY_MANAGER,
    },
    # A branch manager records what the branch spends; accounting posts it.
    "accounting.expense.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "accounting.expense.create": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
    },
    "accounting.expense.post": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER},
    "accounting.expense.cancel": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    # Manual entries: the accountant writes, the accounting manager posts.
    "accounting.journal_entry.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER},
    "accounting.journal_entry.post": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.journal_entry.reverse": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.account.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.account.edit": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.cost_center.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.period.close": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "accounting.period.reopen": {ROLE_COMPANY_ADMIN},
    # A sales user edits customers, but does not raise the limit that stops their own invoices.
    "partners.credit.edit": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    # Linking the company to ZATCA, and what was issued to it.
    "zatca.unit.manage": {ROLE_COMPANY_ADMIN},
    "zatca.document.view": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER, ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR},
    "zatca.document.send": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER, ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER},
    # Quotations and purchase orders. A sales user sends their own quotation; a purchase order needs a manager.
    "sales.order.view": {ROLE_COMPANY_ADMIN, ROLE_BRANCH_MANAGER, ROLE_SALES_USER, ROLE_SALES_MANAGER, ROLE_AUDITOR},
    "sales.order.create": {ROLE_COMPANY_ADMIN, ROLE_SALES_USER, ROLE_SALES_MANAGER},
    "sales.order.approve": {ROLE_COMPANY_ADMIN, ROLE_SALES_USER, ROLE_SALES_MANAGER},
    "purchases.order.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_PURCHASE_USER,
        ROLE_PURCHASE_MANAGER,
        ROLE_INVENTORY_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "purchases.order.create": {ROLE_COMPANY_ADMIN, ROLE_PURCHASE_USER, ROLE_PURCHASE_MANAGER},
    "purchases.order.approve": {ROLE_COMPANY_ADMIN, ROLE_PURCHASE_MANAGER},
    # Returns: whoever writes invoices writes their returns, and whoever posts invoices posts them.
    "sales.return.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "sales.return.create": {ROLE_COMPANY_ADMIN, ROLE_SALES_USER, ROLE_SALES_MANAGER},
    "sales.return.post": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    "purchases.return.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_PURCHASE_USER,
        ROLE_PURCHASE_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "purchases.return.create": {ROLE_COMPANY_ADMIN, ROLE_PURCHASE_USER, ROLE_PURCHASE_MANAGER},
    "purchases.return.post": {ROLE_COMPANY_ADMIN, ROLE_PURCHASE_MANAGER},
    # Who owns the company, and what each owner took, is for the management. Only the company admin decides on it.
    "owners.owner.view": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR},
    "owners.owner.create": {ROLE_COMPANY_ADMIN},
    "owners.movement.view": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR},
    "owners.movement.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "owners.movement.approve": {ROLE_COMPANY_ADMIN},
    "owners.distribution.view": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR},
    "owners.distribution.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "owners.distribution.approve": {ROLE_COMPANY_ADMIN},
    # Salaries are private: a branch manager asks for an advance and follows it, and sees no salary.
    "payroll.employee.view": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT, ROLE_AUDITOR},
    "payroll.employee.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER},
    "payroll.advance.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_BRANCH_MANAGER,
        ROLE_AUDITOR,
    },
    "payroll.advance.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT, ROLE_BRANCH_MANAGER},
    "payroll.advance.approve": {ROLE_COMPANY_ADMIN},
    "payroll.advance.pay": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT},
    "payroll.run.view": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT, ROLE_AUDITOR},
    "payroll.run.create": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT},
    "payroll.run.approve": {ROLE_COMPANY_ADMIN},
    "payroll.run.pay": {ROLE_COMPANY_ADMIN, ROLE_ACCOUNTING_MANAGER, ROLE_ACCOUNTANT},
    # Who sells, what they should sell, and what they collected.
    "sales.rep.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "sales.rep.create": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    "sales.target.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "sales.target.create": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    "sales.collection.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    # Price levels, special prices and changing many at once. Whoever reads products reads the prices.
    "sales.price_list.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_INVENTORY_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "sales.price_list.create": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    # On a sale: another price than the suggested one when the company locks its prices, and one under the lowest.
    "sales.price.edit": {ROLE_COMPANY_ADMIN, ROLE_BRANCH_MANAGER, ROLE_SALES_MANAGER},
    "sales.price.below_minimum": {ROLE_COMPANY_ADMIN, ROLE_SALES_MANAGER},
    # What goods cost, and what a sale earned. A sales user gets neither, in no reply of the API.
    "inventory.cost.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_MANAGER,
        ROLE_PURCHASE_USER,
        ROLE_PURCHASE_MANAGER,
        ROLE_INVENTORY_USER,
        ROLE_INVENTORY_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "sales.profit.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "partners.statement.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_PURCHASE_USER,
        ROLE_PURCHASE_MANAGER,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    # Whoever sells, manages a branch or keeps stock may ask for a transfer. The keeper of the source warehouse decides
    # too, whatever their role is: see inventory/services/transfer_requests.py.
    "inventory.transfer_request.create": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_INVENTORY_USER,
        ROLE_INVENTORY_MANAGER,
    },
    "inventory.transfer_request.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_SALES_USER,
        ROLE_SALES_MANAGER,
        ROLE_INVENTORY_USER,
        ROLE_INVENTORY_MANAGER,
        ROLE_AUDITOR,
    },
    "inventory.transfer_request.decide": {ROLE_COMPANY_ADMIN, ROLE_INVENTORY_MANAGER},
    "inventory.stock_transaction.cancel": {ROLE_COMPANY_ADMIN, ROLE_INVENTORY_MANAGER},
    # Whoever counts is not whoever posts: the counter does not see what the balance says.
    "inventory.stock_count.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_BRANCH_MANAGER,
        ROLE_INVENTORY_USER,
        ROLE_INVENTORY_MANAGER,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "inventory.stock_count.create": {ROLE_COMPANY_ADMIN, ROLE_INVENTORY_USER, ROLE_INVENTORY_MANAGER},
    "inventory.stock_count.post": {ROLE_COMPANY_ADMIN, ROLE_INVENTORY_MANAGER},
    "accounting.reports.view": {
        ROLE_COMPANY_ADMIN,
        ROLE_ACCOUNTANT,
        ROLE_ACCOUNTING_MANAGER,
        ROLE_AUDITOR,
    },
    "analytics.ask": {ROLE_AI_USER},
    "analytics.trace.view": {ROLE_AI_ADMIN},
}


VIEW = ("view",)
EDIT = ("view", "add", "change")


def _model_perms(app_label, model_names, actions):
    return {
        f"{app_label}.{action}_{model_name}"
        for model_name in model_names
        for action in actions
    }


_INVENTORY_MASTER = ("product", "category", "unit")
_INVENTORY_DOCUMENTS = ("stocktransaction", "stockmovement")
_SALES_MODELS = ("salesinvoice", "salesinvoiceitem")
_PURCHASE_MODELS = ("purchaseinvoice", "purchaseinvoiceitem")
_ACCOUNTING_CHART = ("account", "journal")
_ACCOUNTING_ENTRIES = ("journalentry", "journalitem")

_STOCK_LOOKUP = _model_perms("inventory", ("product", "warehouse", "stockbalance"), VIEW)

_BUSINESS_VIEW = (
    _model_perms("partners", ("partner",), VIEW)
    | _model_perms(
        "inventory",
        _INVENTORY_MASTER + ("warehouse", "stockbalance") + _INVENTORY_DOCUMENTS,
        VIEW,
    )
    | _model_perms("sales", _SALES_MODELS, VIEW)
    | _model_perms("purchases", _PURCHASE_MODELS, VIEW)
    | _model_perms("accounting", _ACCOUNTING_CHART + _ACCOUNTING_ENTRIES + ("payment",), VIEW)
)

_SALES_ROLE_PERMS = (
    _model_perms("partners", ("partner",), EDIT)
    | _STOCK_LOOKUP
    | _model_perms("sales", _SALES_MODELS, EDIT)
)
_PURCHASE_ROLE_PERMS = (
    _model_perms("partners", ("partner",), EDIT)
    | _STOCK_LOOKUP
    | _model_perms("purchases", _PURCHASE_MODELS, EDIT)
)
_INVENTORY_ROLE_PERMS = (
    _STOCK_LOOKUP
    | _model_perms("inventory", ("category", "unit"), VIEW)
    | _model_perms("inventory", _INVENTORY_DOCUMENTS, EDIT)
)
_ACCOUNTANT_PERMS = (
    _model_perms("accounting", _ACCOUNTING_CHART, VIEW)
    | _model_perms("accounting", _ACCOUNTING_ENTRIES + ("payment",), EDIT)
    | _model_perms("partners", ("partner",), VIEW)
    | _model_perms("sales", ("salesinvoice",), VIEW)
    | _model_perms("purchases", ("purchaseinvoice",), VIEW)
)
_AI_USER_PERMS = (
    _model_perms("ai_assistant", ("document",), ("view", "add"))
    | _model_perms("ai_assistant", ("documentchunk",), VIEW)
)

# Model permissions per role. They decide who may read and write through the API
# (the resources below). Deletion and user management have rules of their own.
ROLE_MODEL_PERMISSIONS = {
    ROLE_COMPANY_ADMIN: (
        _model_perms("partners", ("partner",), EDIT)
        | _model_perms("inventory", _INVENTORY_MASTER + ("warehouse",) + _INVENTORY_DOCUMENTS, EDIT)
        | _model_perms("inventory", ("stockbalance",), VIEW)
        | _model_perms("sales", _SALES_MODELS, EDIT)
        | _model_perms("purchases", _PURCHASE_MODELS, EDIT)
        | _model_perms("accounting", _ACCOUNTING_CHART + _ACCOUNTING_ENTRIES + ("payment",), EDIT)
        | _model_perms("core", ("company",), VIEW)
        | _model_perms("core", ("branch", "fiscalyear"), EDIT)
        | _model_perms("core", ("auditlog",), VIEW)
    ),
    ROLE_BRANCH_MANAGER: (
        _BUSINESS_VIEW
        | _model_perms("partners", ("partner",), EDIT)
        | _model_perms("sales", _SALES_MODELS, EDIT)
        | _model_perms("purchases", _PURCHASE_MODELS, EDIT)
        | _model_perms("inventory", _INVENTORY_DOCUMENTS, EDIT)
    ),
    ROLE_SALES_USER: _SALES_ROLE_PERMS,
    ROLE_SALES_MANAGER: _SALES_ROLE_PERMS,
    ROLE_PURCHASE_USER: _PURCHASE_ROLE_PERMS,
    ROLE_PURCHASE_MANAGER: _PURCHASE_ROLE_PERMS,
    ROLE_INVENTORY_USER: _INVENTORY_ROLE_PERMS,
    ROLE_INVENTORY_MANAGER: (
        _INVENTORY_ROLE_PERMS
        | _model_perms("inventory", _INVENTORY_MASTER + ("warehouse",), EDIT)
    ),
    ROLE_ACCOUNTANT: _ACCOUNTANT_PERMS,
    ROLE_ACCOUNTING_MANAGER: (
        _ACCOUNTANT_PERMS
        | _model_perms("accounting", _ACCOUNTING_CHART, EDIT)
        | _model_perms("core", ("fiscalyear",), EDIT)
    ),
    ROLE_AUDITOR: (
        _BUSINESS_VIEW
        | _model_perms("core", ("company", "branch", "fiscalyear", "auditlog"), VIEW)
    ),
    ROLE_AI_USER: _AI_USER_PERMS,
    ROLE_AI_ADMIN: _AI_USER_PERMS | _model_perms("ai_assistant", ("document",), ("change",)),
}


def _roles_with(permission):
    return {role for role, permissions in ROLE_MODEL_PERMISSIONS.items() if permission in permissions}


# API resources with create, edit and delete, and the model whose permissions
# decide who may do it. Lines (invoice items, stock movements) belong to their
# document: adding, changing or removing one is an edit of the document.
MASTER_DATA_RESOURCES = {
    "partners.partner": ("partners", "partner"),
    "inventory.product": ("inventory", "product"),
    "inventory.warehouse": ("inventory", "warehouse"),
    "inventory.unit": ("inventory", "unit"),
    "inventory.category": ("inventory", "category"),
    "core.branch": ("core", "branch"),
}
DOCUMENT_RESOURCES = {
    "inventory.stock_transaction": ("inventory", "stocktransaction"),
    "sales.invoice": ("sales", "salesinvoice"),
    "purchases.invoice": ("purchases", "purchaseinvoice"),
    "accounting.payment": ("accounting", "payment"),
}

READ_ONLY_RESOURCES = {
    "inventory.stock_balance": ("inventory", "stockbalance"),
    "accounting.account": ("accounting", "account"),
    "accounting.journal_entry": ("accounting", "journalentry"),
    "core.company": ("core", "company"),
}

for _resource, (_app, _model) in {**MASTER_DATA_RESOURCES, **DOCUMENT_RESOURCES, **READ_ONLY_RESOURCES}.items():
    ROLE_ACTIONS[f"{_resource}.view"] = _roles_with(f"{_app}.view_{_model}")

# Units are names every document needs ("Piece"), so every user reads them.
ROLE_ACTIONS["inventory.unit.view"] = set(SYSTEM_ROLES)

# Every company user reads the branches of their scope, to pick one for a document.
ROLE_ACTIONS["core.branch.view"] = set(SYSTEM_ROLES)

# Products carry their category, so whoever reads products reads the category names.
ROLE_ACTIONS["inventory.category.view"] = set(ROLE_ACTIONS["inventory.product.view"])

# The summary adds up sales, purchases, payments and stock in one answer.
ROLE_ACTIONS["dashboard.summary.view"] = (
    ROLE_ACTIONS["sales.invoice.view"]
    & ROLE_ACTIONS["purchases.invoice.view"]
    & ROLE_ACTIONS["accounting.payment.view"]
    & ROLE_ACTIONS["inventory.stock_balance.view"]
)

for _resource, (_app, _model) in {**MASTER_DATA_RESOURCES, **DOCUMENT_RESOURCES}.items():
    ROLE_ACTIONS[f"{_resource}.create"] = _roles_with(f"{_app}.add_{_model}")
    ROLE_ACTIONS[f"{_resource}.edit"] = _roles_with(f"{_app}.change_{_model}")
    # Whoever edits a document may delete its draft (the views refuse anything
    # but drafts). Master data is deleted by the company admin only.
    ROLE_ACTIONS[f"{_resource}.delete"] = (
        set(ROLE_ACTIONS[f"{_resource}.edit"])
        if _resource in DOCUMENT_RESOURCES
        else {ROLE_COMPANY_ADMIN}
    )

for _resource in (
    "accounting.expense",
    "accounting.journal_entry",
    "accounting.cost_center",
    "inventory.stock_count",
    "owners.owner",
    "owners.movement",
    "owners.distribution",
    "payroll.employee",
    "payroll.advance",
    "payroll.run",
    "sales.rep",
    "sales.target",
    "sales.price_list",
):
    for _verb in ("edit", "delete"):
        ROLE_ACTIONS[f"{_resource}.{_verb}"] = set(ROLE_ACTIONS[f"{_resource}.create"])

# Whoever writes something that can belong to a cost center chooses one, and whoever reads the reports filters by one.
ROLE_ACTIONS["accounting.cost_center.view"] = set().union(
    *(
        ROLE_ACTIONS[action]
        for action in (
            "sales.invoice.create", "purchases.invoice.create", "accounting.payment.create", "accounting.expense.create",
            "accounting.journal_entry.create", "accounting.reports.view",
        )
    )
)  # fmt: skip

# Units are shared by all companies, so no company role may delete one. A
# company's legal identity (name, tax number, commercial record) is set by
# whoever runs the system. Branches are closed, never deleted.
# `core.system.manage` opens the system administration (ADR-0019).
MANAGE_SYSTEM = "core.system.manage"
SYSTEM_ADMIN_ACTIONS = {"inventory.unit.delete", "core.company.edit_legal", MANAGE_SYSTEM}
for _action in SYSTEM_ADMIN_ACTIONS:
    ROLE_ACTIONS[_action] = set()
del ROLE_ACTIONS["core.branch.delete"]

# The contact details only: see `core.company.edit_legal`.
ROLE_ACTIONS["core.company.edit"] = {ROLE_COMPANY_ADMIN}

# The quantity changes by documents only. When a warehouse is low on a product is up to whoever keeps the products.
ROLE_ACTIONS["inventory.stock_balance.edit"] = set(ROLE_ACTIONS["inventory.product.edit"])

# Who changed what holds figures of every part of the company, salaries too.
ROLE_ACTIONS["core.activity.view"] = {ROLE_COMPANY_ADMIN, ROLE_AUDITOR}


# Tells the frontend whether to show the user administration. The endpoint
# itself is guarded by can_manage_users(), which this mirrors.
ROLE_ACTIONS["users.user.manage"] = {ROLE_COMPANY_ADMIN}


def sync_role_groups(app_label=None, using=DEFAULT_DB_ALIAS, apps=global_apps):
    """
    Create missing role groups and grant their mapped model permissions.

    Pass `app_label` to grant only that app's permissions. Permissions are only
    added, never removed, so other grants are kept.
    Returns the number of groups created.
    """
    group_model = apps.get_model("auth", "Group")
    permission_model = apps.get_model("auth", "Permission")

    groups = {
        group.name: group
        for group in group_model.objects.using(using).filter(name__in=SYSTEM_ROLES)
    }
    missing = [name for name in SYSTEM_ROLES if name not in groups]
    for name in missing:
        groups[name] = group_model.objects.using(using).create(name=name)

    wanted = {
        role: {
            tuple(perm.split(".", 1))
            for perm in perms
            if app_label is None or perm.split(".", 1)[0] == app_label
        }
        for role, perms in ROLE_MODEL_PERMISSIONS.items()
    }
    needed = set().union(*wanted.values())
    if not needed:
        return len(missing)

    permissions = {
        (perm.content_type.app_label, perm.codename): perm
        for perm in permission_model.objects.using(using)
        .filter(
            content_type__app_label__in={label for label, _ in needed},
            codename__in={codename for _, codename in needed},
        )
        .select_related("content_type")
    }

    for role, keys in wanted.items():
        role_permissions = [permissions[key] for key in keys if key in permissions]
        if role_permissions:
            groups[role].permissions.add(*role_permissions)

    return len(missing)


def create_default_groups():
    return sync_role_groups()


# Role group every user of a given user_type always gets.
USER_TYPE_DEFAULT_ROLES = {
    "company_admin": ROLE_COMPANY_ADMIN,
    "branch_manager": ROLE_BRANCH_MANAGER,
}


def set_user_roles(user, role_names):
    """Replace the user's ERP role groups; non-ERP groups are left untouched."""
    unknown = set(role_names) - set(SYSTEM_ROLES)
    if unknown:
        raise ValueError(f"Unknown ERP roles: {', '.join(sorted(unknown))}")

    user.groups.remove(*user.groups.filter(name__in=SYSTEM_ROLES).exclude(name__in=role_names))
    for role_name in role_names:
        assign_role(user, role_name)


def is_system_admin(user):
    if not user or not user.is_authenticated:
        return False
    return user.is_superuser or getattr(user, "user_type", None) == "system_admin"


def is_company_admin(user):
    if not user or not user.is_authenticated or not getattr(user, "company_id", None):
        return False
    if getattr(user, "user_type", None) == "company_admin":
        return True
    return ROLE_COMPANY_ADMIN in user_role_names(user)


def can_manage_users(user):
    return is_system_admin(user) or is_company_admin(user)


def user_role_names(user):
    if not user or not user.is_authenticated:
        return set()
    return set(user.groups.values_list("name", flat=True))


def has_role(user, *role_names):
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    if getattr(user, "user_type", None) in {"system_admin", "company_admin"}:
        return True
    return bool(user_role_names(user).intersection(role_names))


def has_company_wide_access(user):
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    if getattr(user, "user_type", None) in {"system_admin", "company_admin"}:
        return True
    return bool(user_role_names(user).intersection(COMPANY_WIDE_ROLES))


def branch_filter_q(user, *branch_paths):
    if has_company_wide_access(user):
        return Q()

    if not getattr(user, "branch_id", None):
        return Q(pk__in=[])

    query = Q()
    for branch_path in branch_paths:
        query |= Q(**{branch_path: user.branch_id})
    return query


def scope_queryset_to_user_branch(queryset, user, *branch_paths):
    return queryset.filter(branch_filter_q(user, *branch_paths)).distinct()


def user_can_access_branch_id(user, branch_id):
    if branch_id is None:
        return True
    if has_company_wide_access(user):
        return True
    return bool(getattr(user, "branch_id", None) and branch_id == user.branch_id)


def object_branch_ids(obj):
    branch_ids = []

    branch_id = getattr(obj, "branch_id", None)
    if branch_id:
        branch_ids.append(branch_id)

    invoice = getattr(obj, "invoice", None)
    if invoice and getattr(invoice, "branch_id", None):
        branch_ids.append(invoice.branch_id)

    transaction = getattr(obj, "transaction", None)
    if transaction:
        branch_ids.extend(object_branch_ids(transaction))

    source_warehouse = getattr(obj, "source_warehouse", None)
    if source_warehouse and getattr(source_warehouse, "branch_id", None):
        branch_ids.append(source_warehouse.branch_id)

    destination_warehouse = getattr(obj, "destination_warehouse", None)
    if destination_warehouse and getattr(destination_warehouse, "branch_id", None):
        branch_ids.append(destination_warehouse.branch_id)

    warehouse = getattr(obj, "warehouse", None)
    if warehouse and getattr(warehouse, "branch_id", None):
        branch_ids.append(warehouse.branch_id)

    linked_payment = getattr(obj, "linked_payment", None)
    if linked_payment and getattr(linked_payment, "branch_id", None):
        branch_ids.append(linked_payment.branch_id)

    sales_invoice = getattr(obj, "sales_invoice", None)
    if sales_invoice and getattr(sales_invoice, "branch_id", None):
        branch_ids.append(sales_invoice.branch_id)

    purchase_invoice = getattr(obj, "purchase_invoice", None)
    if purchase_invoice and getattr(purchase_invoice, "branch_id", None):
        branch_ids.append(purchase_invoice.branch_id)

    stock_transaction = getattr(obj, "stock_transaction", None)
    if stock_transaction:
        branch_ids.extend(object_branch_ids(stock_transaction))

    return branch_ids


def user_can_access_branch_object(user, obj):
    if has_company_wide_access(user):
        return True

    branch_ids = object_branch_ids(obj)
    if not branch_ids:
        return True

    user_branch_id = getattr(user, "branch_id", None)
    return bool(user_branch_id and user_branch_id in branch_ids)


def has_erp_action_permission(user, action):
    if action in SYSTEM_ADMIN_ACTIONS:
        return is_system_admin(user)
    # E-invoicing is Saudi: nobody in a company elsewhere is offered it.
    company = getattr(user, "company", None)
    if action.startswith("zatca.") and company is not None and not company.in_saudi:
        return False
    allowed_roles = ROLE_ACTIONS.get(action, set())
    return has_role(user, *allowed_roles)


def allowed_erp_actions(user):
    """Sorted ROLE_ACTIONS keys the user may perform. Without a company, only a system admin has any."""
    if not getattr(user, "company_id", None):
        return [MANAGE_SYSTEM] if is_system_admin(user) else []
    return sorted(action for action in ROLE_ACTIONS if has_erp_action_permission(user, action))


def assign_role(user, role_name):
    if role_name not in SYSTEM_ROLES:
        raise ValueError(f"Unknown ERP role: {role_name}")

    group, _ = Group.objects.get_or_create(name=role_name)
    user.groups.add(group)
    return group
