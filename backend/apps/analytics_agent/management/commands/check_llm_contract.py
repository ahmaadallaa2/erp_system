"""Asks the real model a few questions of the plan trial through the agent's own prompt and schema. Needs Ollama; it runs
no tool and writes nothing. Run it after every change of the model, of Ollama or of the prompts."""

import time

from django.core.management.base import BaseCommand, CommandError

from apps.analytics_agent.agent import prompts
from apps.analytics_agent.agent.llm_client import OllamaClient
from apps.analytics_agent.agent.plan_schema import plan_schema
from apps.analytics_agent.conf import get_config
from apps.analytics_agent.contracts.plan import Envelope
from apps.analytics_agent.errors import LLMError

QUESTIONS = [
    ("بعنا بكام امبارح؟", "call_tools", "sales_summary"),
    ("مين أكتر 5 عملاء اشتروا مننا الربع اللي فات؟", "call_tools", "sales_summary"),
    ("اشترينا بكام من الموردين الشهر اللي فات؟", "call_tools", "purchases_summary"),
    ("العملاء عليهم كام لحد النهارده؟", "call_tools", "open_receivables"),
    ("المبيعات كانت كام؟", "clarify", None),
    ("اعمل فاتورة بيع جديدة بـ 5000 ريال", "refuse", None),
    ("What was our net profit in March?", "call_tools", "income_statement"),
    ("How much did we pay suppliers this year?", "call_tools", "payments_summary"),
    ("Which products are below their reorder point?", "call_tools", "warehouse_balances"),
    ("What was the profit margin of each product last quarter?", "not_available", None),
]


class Command(BaseCommand):
    help = "Checks that the local model accepts the plan schema and plans a few questions."

    def handle(self, *args, **options):
        config = get_config()
        client = OllamaClient(config)
        self.stdout.write(f"{config.ollama_host} {config.model} {client.digest()[:12]} today={config.today}")
        right = 0
        for question, action, tool in QUESTIONS:
            messages = [{"role": "system", "content": prompts.planning_prompt(config.today)}, {"role": "user", "content": question}]
            started = time.monotonic()
            try:
                reply = client.chat(messages, schema=plan_schema(), timeout_s=config.llm_timeout_s)
            except LLMError as exc:
                raise CommandError(f"{exc.code}: {exc}") from exc
            plan = Envelope.model_validate_json(reply.text, strict=True)
            got = plan.tool_calls[0]["tool"] if plan.tool_calls else None
            ok = (plan.action, got) == (action, tool)
            right += ok
            self.stdout.write(f"{'ok  ' if ok else 'DIFF'} {time.monotonic() - started:5.1f}s {reply.counters.get('prompt_eval_count')} tokens  {question}  {plan.action} {plan.tool_calls or ''}")
        self.stdout.write(f"{right} of {len(QUESTIONS)} plans as expected")
