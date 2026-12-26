from datetime import timedelta
from io import StringIO
from unittest import mock

from django.core.management import CommandError, call_command
from django.db import DatabaseError, connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from apps.analytics_agent.contracts.facts import sha256
from apps.analytics_agent.db import trace_purge_allowed
from apps.analytics_agent.models import AgentTurn, Conversation, ToolCallRecord
from apps.analytics_agent.models.trace import AppendOnlyError
from apps.analytics_agent.tests.base import AgentTestCase, plan, sales
from apps.core.models.company import Company
from apps.users.models import User

QUESTION = "بعنا بكام الشهر اللي فات؟"


class TraceTests(AgentTestCase):
    def test_the_trace_holds_what_is_needed_to_check_an_answer(self):
        turn = self.ask(QUESTION, plan(sales()))
        turn = AgentTurn.objects.get(pk=turn.pk)
        record = turn.calls.get()
        self.assertEqual(record.facts_sha256, sha256(record.facts))
        self.assertEqual(record.params_proposed["period"], {"relative": "last_month"})
        self.assertEqual(record.params_resolved["start_date"], "2026-10-01")
        self.assertEqual(turn.llm_outputs[0]["text"], plan(sales()))
        self.assertTrue(turn.prompt_version)

    def test_python_refuses_changes(self):
        turn = self.ask(QUESTION, plan(sales()))
        for change in (turn.save, turn.delete, self.calls[0].delete):
            with self.assertRaises(AppendOnlyError):
                change()

    def test_postgresql_refuses_changes(self):
        turn = self.ask(QUESTION, plan(sales()))
        changes = (
            lambda: AgentTurn.objects.filter(pk=turn.pk).update(answer_text="x"),
            lambda: ToolCallRecord.objects.filter(turn=turn)._raw_delete("default"),
            lambda: AgentTurn.objects.filter(pk=turn.pk)._raw_delete("default"),
        )
        for change in changes:
            with self.assertRaisesMessage(DatabaseError, "append-only"), transaction.atomic():
                change()

    def test_purge_deletes_only_what_is_old_enough(self):
        with mock.patch("django.utils.timezone.now", return_value=timezone.now() - timedelta(days=40)):
            old = self.ask(QUESTION, plan(sales()))
        new = self.ask(QUESTION, plan(sales()))
        day = (timezone.now() - timedelta(days=30)).date().isoformat()
        with self.assertRaises(CommandError):
            call_command("purge_analytics_traces", before=day)
        call_command("purge_analytics_traces", before=day, confirm=True, stdout=StringIO())
        self.assertEqual(list(AgentTurn.objects.values_list("pk", flat=True)), [new.pk])
        self.assertFalse(Conversation.objects.filter(pk=old.conversation_id).exists())


class TruncateTests(TransactionTestCase):
    def test_only_an_empty_table_or_the_bypass_can_be_truncated(self):
        def truncate():
            with connection.cursor() as cursor:
                cursor.execute("TRUNCATE analytics_agent_agentturn CASCADE")

        truncate()
        company = Company.objects.create(name="C")
        user = User.objects.create_user(email="u@example.com", password="x", full_name="U", company=company)
        conversation = Conversation.objects.create(company=company, user=user)
        AgentTurn.objects.create(
            conversation=conversation, company=company, user=user, turn_index=1, question="q", language="en", outcome="failed", model_name="m",
            prompt_version="p", agent_version="a",
        )  # fmt: skip
        with self.assertRaisesMessage(DatabaseError, "append-only"):
            truncate()
        with trace_purge_allowed():
            truncate()
        self.assertEqual(AgentTurn.objects.count(), 0)
