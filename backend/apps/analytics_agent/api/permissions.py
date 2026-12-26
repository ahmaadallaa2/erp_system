from apps.users.api.permissions import HasERPActionPermission


class IsAIUser(HasERPActionPermission):
    """AIUser asks questions (FR-26). What a question may read is decided by the user's other roles, tool by tool."""

    action = "analytics.ask"


class IsAIAdmin(HasERPActionPermission):
    """AIAdmin reads the questions of the company (FR-25)."""

    action = "analytics.trace.view"
