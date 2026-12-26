from django.db import migrations

# ADR-0004: a trace is evidence, so PostgreSQL refuses to change or delete it. Only `purge_analytics_traces` and the
# generator's `flush` of a dedicated database set the bypass, for their own transaction. TRUNCATE of an empty table is
# allowed: that is what Django does between tests.
TABLES = ("analytics_agent_agentturn", "analytics_agent_toolcallrecord")

CREATE = """
CREATE FUNCTION analytics_agent_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    filled boolean;
BEGIN
    IF current_setting('wethaq.allow_trace_purge', true) = 'on' AND TG_OP <> 'UPDATE' THEN
        RETURN OLD;
    END IF;
    IF TG_OP = 'TRUNCATE' THEN
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I)', TG_TABLE_SCHEMA, TG_TABLE_NAME) INTO filled;
        IF NOT filled THEN
            RETURN NULL;
        END IF;
    END IF;
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END
$$;
""" + "".join(
    f"""
CREATE TRIGGER append_only_row BEFORE UPDATE OR DELETE ON {table}
    FOR EACH ROW EXECUTE FUNCTION analytics_agent_append_only();
CREATE TRIGGER append_only_table BEFORE TRUNCATE ON {table}
    FOR EACH STATEMENT EXECUTE FUNCTION analytics_agent_append_only();
"""
    for table in TABLES
)

DROP = (
    "".join(f"DROP TRIGGER append_only_row ON {t}; DROP TRIGGER append_only_table ON {t};" for t in TABLES)
    + "DROP FUNCTION analytics_agent_append_only();"
)


class Migration(migrations.Migration):
    dependencies = [("analytics_agent", "0001_traces")]

    operations = [migrations.RunSQL(CREATE, DROP)]
