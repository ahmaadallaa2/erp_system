"""Why a question got no answer. The codes are a closed list: the page and the evaluation read them."""


class AgentError(Exception):
    """Ends the question with an outcome. The message goes to the trace and the log, never to the user or the model."""

    outcome = "failed"
    code = "internal_error"

    def __init__(self, message="", *, code=None):
        super().__init__(message or code or self.code)
        self.code = code or self.code


class NoDataScope(AgentError):
    """Neither company-wide nor assigned to a branch (OI-23): "no branch" is not "no sales"."""

    outcome = "refused"
    code = "no_data_scope"


class LLMError(AgentError):
    code = "llm_unavailable"


class ToolTimeout(AgentError):
    code = "tool_timeout"


class ToolError(AgentError):
    code = "tool_error"
