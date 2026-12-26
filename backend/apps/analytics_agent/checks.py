from django.core.checks import Error, register

SCOPE_KEYS = frozenset({"company", "company_id", "branch", "branch_id", "user", "user_id", "role", "tenant", "tenant_id"})


@register()
def tool_registry(app_configs, **kwargs):
    """A misspelled permission would refuse everybody and look like a role problem, so it stops the server instead."""
    from apps.analytics_agent.tools.registry import TOOLS
    from apps.users.roles import ROLE_ACTIONS

    errors = []
    for tool in TOOLS.values():
        fields = set(tool.llm_params.model_fields)
        if tool.required_action not in ROLE_ACTIONS:
            errors.append(Error(f"{tool.name}: unknown action {tool.required_action}", id="analytics.E001"))
        if tool.llm_params.model_config.get("extra") != "forbid" or not tool.llm_params.model_config.get("strict"):
            errors.append(Error(f"{tool.name}: parameters must be strict and forbid unknown fields", id="analytics.E002"))
        if fields & SCOPE_KEYS:
            errors.append(Error(f"{tool.name}: scope is not a parameter", id="analytics.E003"))
        if set(tool.entities) - fields or (tool.period_required and "period" not in fields):
            errors.append(Error(f"{tool.name}: entities or period do not match its parameters", id="analytics.E004"))
    return errors
