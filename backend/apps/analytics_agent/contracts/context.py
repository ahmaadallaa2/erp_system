from dataclasses import dataclass
from datetime import date, datetime

from apps.analytics_agent.conf import AgentConfig
from apps.analytics_agent.errors import NoDataScope
from apps.core.models.company import Branch, Company
from apps.core.models.system_settings import SystemSetting
from apps.users.models import User
from apps.users.roles import has_company_wide_access


@dataclass(frozen=True)
class ToolContext:
    """Whose data a tool may read. Made from the signed-in user and nothing else (FR-09)."""

    user: User
    company: Company
    branch: Branch | None  # None only for a user who sees the whole company
    today: date
    data_as_of: datetime
    currency: str


def build_context(user: User, config: AgentConfig) -> ToolContext:
    """The user is the one the database returns now, not the claims of the token, which stay valid after a transfer."""
    company_wide = has_company_wide_access(user)
    if not company_wide and not user.branch_id:
        raise NoDataScope("the user has no branch and no company-wide role")
    # Not SystemSetting.get_settings(): it inserts a missing row.
    currency = SystemSetting.objects.values_list("default_currency", flat=True).first()
    return ToolContext(
        user=user,
        company=user.company,
        branch=None if company_wide else user.branch,
        today=config.today,
        data_as_of=config.data_as_of,
        currency=currency or SystemSetting._meta.get_field("default_currency").default,
    )
