from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from apps.analytics_agent.db import trace_purge_allowed
from apps.analytics_agent.models import AgentTurn, Conversation, ToolCallRecord


class Command(BaseCommand):
    help = "Deletes the analytics traces before a day. The only way to delete them (ADR-0004)."

    def add_arguments(self, parser):
        parser.add_argument("--before", required=True, type=date.fromisoformat, metavar="YYYY-MM-DD")
        parser.add_argument("--confirm", action="store_true")

    def handle(self, *args, before, confirm, **options):
        turns = AgentTurn.objects.filter(created_at__date__lt=before)
        count = turns.count()
        if not confirm:
            raise CommandError(f"This deletes {count} questions asked before {before}. Add --confirm to do it.")
        with trace_purge_allowed():
            calls, _ = ToolCallRecord.objects.filter(turn__in=turns).delete()
            count, _ = turns.delete()
            empty, _ = Conversation.objects.filter(Q(created_at__date__lt=before) & Q(turns__isnull=True)).delete()
        self.stdout.write(f"Deleted {count} questions, {calls} tool calls and {empty} conversations before {before}.")
