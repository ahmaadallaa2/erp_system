"""The currency belongs to a company (ADR-0020). Every company starts with the one that was set for the whole system."""

from django.db import migrations, models


def keep_the_present_one(apps, schema_editor):
    present = apps.get_model("core", "SystemSetting").objects.values_list("default_currency", flat=True).first()
    if present in ("EGP", "AED", "USD"):
        apps.get_model("core", "Company").objects.update(currency=present)


class Migration(migrations.Migration):
    dependencies = [("core", "0009_system_administration")]

    operations = [
        migrations.AddField(
            model_name="company",
            name="currency",
            field=models.CharField(default="SAR", max_length=3, verbose_name="العملة"),
        ),
        migrations.RunPython(keep_the_present_one, migrations.RunPython.noop),
    ]
