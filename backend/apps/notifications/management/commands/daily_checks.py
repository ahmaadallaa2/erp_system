from django.core.management.base import BaseCommand

from apps.core.models import Company
from apps.notifications import daily


class Command(BaseCommand):
    help = "Tells people about what is due today, once a day for each company. Safe to run more often."

    def handle(self, *args, **options):
        done = sum(daily.run(company) for company in Company.objects.filter(is_active=True))
        self.stdout.write(f"{done} companies checked.")
