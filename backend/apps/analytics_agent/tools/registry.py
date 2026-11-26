"""Tool registry: catalog + validate + execute."""

from __future__ import annotations

from .catalog import list_tools
from .executors import run_tool
from .validators import validate_tool_call


class ToolRegistry:
    @staticmethod
    def catalog(*, include_stretch: bool = True):
        return list_tools(include_stretch=include_stretch)

    @staticmethod
    def invoke(user, tool_name: str, params: dict | None = None):
        cleaned = validate_tool_call(user, tool_name, params)
        data = run_tool(user, tool_name, cleaned)
        return {
            "tool": tool_name,
            "params": cleaned,
            "data": data,
        }
