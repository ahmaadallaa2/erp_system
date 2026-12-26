from django.db import transaction
from django.db.models import Max

from apps.analytics_agent.models import AgentTurn, Conversation, ToolCallRecord


def write_turn(turn: AgentTurn, calls: list[ToolCallRecord]) -> None:
    """Writes the trace once, in a transaction of its own. The lock gives two questions at once two different numbers."""
    with transaction.atomic():
        if turn.conversation._state.adding:
            turn.conversation.save(force_insert=True)
        else:
            Conversation.objects.select_for_update().get(pk=turn.conversation_id)
        last = AgentTurn.objects.filter(conversation_id=turn.conversation_id).aggregate(last=Max("turn_index"))["last"]
        turn.turn_index = (last or 0) + 1
        turn.save(force_insert=True)
        ToolCallRecord.objects.bulk_create(calls)
