"""Read-only transactions (FR-12). The only file of the agent that opens a cursor (OI-26); every statement is constant."""

import time
from contextlib import contextmanager

from django.db import connection, transaction

from apps.analytics_agent.errors import ToolTimeout


@contextmanager
def read_only_transaction(deadline: float):
    """Runs the block so that PostgreSQL refuses every write, and stops it at `deadline` (time.monotonic()).

    `statement_timeout` limits one statement, so the time that is left is set again before each one (OI-25). All
    statements see one state of the database (OI-29), except inside a test's own transaction, where PostgreSQL no longer
    allows to change the isolation level.
    """
    nested = connection.in_atomic_block

    def guard(execute, sql, params, many, context):
        left = int((deadline - time.monotonic()) * 1000)
        if left <= 0:
            raise ToolTimeout("no time left before a statement")
        with connection.connection.cursor() as cursor:
            cursor.execute("SET LOCAL statement_timeout = %s", [left])
        return execute(sql, params, many, context)

    with transaction.atomic(durable=True):
        with connection.cursor() as cursor:
            if not nested:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            cursor.execute("SET TRANSACTION READ ONLY")
        with connection.execute_wrapper(guard):
            yield
        if nested:
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL statement_timeout = DEFAULT")


@contextmanager
def trace_purge_allowed():
    """Lets the append-only trigger pass inside this transaction. For the purge command only (ADR-0004)."""
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL wethaq.allow_trace_purge = 'on'")
        yield
