"""Accounts a feature needs beyond the standard chart. One is made the first time a company uses the feature.

They are found by their role and not by a code, because a company may already have given the next code to an account of
its own.
"""

from django.db import transaction

from apps.accounting.models import Account

# role: (name, code of its group)
ROLES = {
    "stock_differences": ("Inventory Differences", "5000"),
    "sales_returns": ("Sales Returns", "4000"),
    "vat_output": ("VAT on Sales", "2000"),
    "vat_input": ("VAT on Purchases", "1000"),
    "owners_capital": ("Owners' Capital", "3000"),
    "owners_current": ("Owners' Current Accounts", "2000"),
    "distributed_profits": ("Distributed Profits", "3000"),
    "salaries": ("Salaries and Wages", "5000"),
    "salaries_payable": ("Salaries Payable", "2000"),
    "employee_advances": ("Employee Advances", "1000"),
}


@transaction.atomic
def system_account(company, role):
    found = Account.objects.filter(company=company, system_role=role, is_deleted=False).first()
    if found:
        return found
    name, group_code = ROLES[role]
    # Two documents that need it first at the same moment make it once. The group is locked and not the company: a
    # change of the VAT rate holds the company and waits for the drafts, one of which may be the document here.
    group = Account.objects.select_for_update(no_key=True).get(company=company, code=group_code, is_deleted=False)
    found = Account.objects.filter(company=company, system_role=role, is_deleted=False).first()
    if found:
        return found
    taken = set(Account.objects.filter(company=company).values_list("code", flat=True))
    code = int(group_code) + 1
    while str(code) in taken:
        code += 1
    return Account.objects.create(
        company=company,
        code=str(code),
        name=name,
        parent=group,
        account_type=group.account_type,
        normal_balance=group.normal_balance,
        system_role=role,
    )
