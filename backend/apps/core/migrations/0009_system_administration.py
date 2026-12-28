"""
The default currency is the one the pages always showed, and the admin site is gone (ADR-0019).

Django keeps the table of the admin site's own log. It pointed to the users with a foreign key that no model knows any
more, so a user could not be removed and the test data could not be emptied. The rows stay; the key goes.
"""

from django.db import migrations, models


def release_admin_log(apps, schema_editor):
    connection = schema_editor.connection
    with connection.cursor() as cursor:
        if "django_admin_log" not in connection.introspection.table_names(cursor):
            return
        found = connection.introspection.get_constraints(cursor, "django_admin_log")
    table = schema_editor.quote_name("django_admin_log")
    for name, constraint in found.items():
        if constraint["foreign_key"]:
            schema_editor.execute(f"ALTER TABLE {table} DROP CONSTRAINT {schema_editor.quote_name(name)}")


class Migration(migrations.Migration):
    dependencies = [("core", "0008_audit_company")]

    operations = [
        migrations.AlterField(
            model_name="systemsetting",
            name="default_currency",
            field=models.CharField(default="SAR", max_length=10, verbose_name="العملة الافتراضية"),
        ),
        migrations.RunPython(release_admin_log, migrations.RunPython.noop),
    ]
