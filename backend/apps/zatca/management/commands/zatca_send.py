from django.core.management.base import BaseCommand

from apps.zatca.services import send_waiting


class Command(BaseCommand):
    help = "Sends the e-invoices that wait to ZATCA. Run it every few minutes: a simplified invoice has 24 hours."

    def handle(self, *args, **options):
        done = send_waiting()
        self.stdout.write(f"sent {done['sent']}, rejected {done['rejected']}, waiting {done['waiting']}")
