from django.db import migrations

# The services wrote these notes themselves, so a document that a person gave the number of an invoice is not taken.
SIDES = (
    ("sales_invoice_id", "sales_salesinvoice", "Sales Invoice: ", "OUT", "IN"),
    ("purchase_invoice_id", "purchases_purchaseinvoice", "Purchase Invoice: ", "IN", "OUT"),
)


def link(apps, schema_editor):
    """Documents from before the link get it, so nothing has to go by the text of `reference`."""
    for column, table, about, moves, takes_back in SIDES:
        schema_editor.execute(
            f"""
            UPDATE inventory_stocktransaction AS d SET {column} = i.id FROM {table} AS i
            WHERE d.{column} IS NULL AND d.company_id = i.company_id AND d.source_warehouse_id = i.warehouse_id
              AND ((d.transaction_type = %s AND d.reference = i.invoice_number AND d.notes = %s || i.invoice_number)
                OR (d.transaction_type = %s AND d.reference = 'REV-' || i.invoice_number
                    AND starts_with(d.notes, %s || i.invoice_number || ';')))
            """,
            [moves, about, takes_back, "Reversal of " + about],
        )


class Migration(migrations.Migration):
    dependencies = [("inventory", "0011_link_of_invoices")]
    operations = [migrations.RunPython(link, migrations.RunPython.noop)]
