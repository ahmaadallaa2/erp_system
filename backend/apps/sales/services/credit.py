"""The credit limit of a customer. It is checked only in a company that asks for it."""

from apps.partners.models import Partner


def check_credit(invoice) -> None:
    """Refuses an invoice that takes its customer over their limit. A limit of 0 is no limit."""
    if not invoice.company.enforce_credit_limit:
        return
    # Locked, so two invoices posted at the same moment cannot both fit under the limit.
    customer = Partner.objects.select_for_update(no_key=True).get(pk=invoice.customer_id)
    if customer.credit_limit <= 0:
        return
    owed = customer.owes
    if owed + invoice.total_amount > customer.credit_limit:
        raise ValueError(
            f"The credit limit of '{customer.name}' would be exceeded. "
            f"Limit: {customer.credit_limit}, Owed: {owed}, Invoice: {invoice.total_amount}"
        )
