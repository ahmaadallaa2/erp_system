"""The local model (ADR-0001). There is no cloud client: the code that could send data outside does not exist."""

import logging
from dataclasses import dataclass, field
from typing import Protocol

import httpx
import ollama

from apps.analytics_agent.conf import AgentConfig
from apps.analytics_agent.errors import LLMError

logger = logging.getLogger(__name__)
PLAN_TOKENS = 700
TEXT_TOKENS = 300


@dataclass(frozen=True)
class LLMReply:
    text: str
    complete: bool = True  # False: cut off by the token limit
    counters: dict = field(default_factory=dict)


class LLMClient(Protocol):
    def chat(self, messages: list[dict], *, schema: dict | None, timeout_s: float) -> LLMReply: ...

    def digest(self) -> str: ...


_digests: dict[tuple[str, str], str] = {}


class OllamaClient:
    def __init__(self, config: AgentConfig):
        self.config = config

    def chat(self, messages, *, schema, timeout_s):
        config = self.config
        # Ollama can serve cloud models through the same local address (OI-30).
        if "cloud" in config.model.rsplit(":", 1)[-1]:
            raise LLMError(f"{config.model} is a cloud model", code="llm_model_missing")
        try:
            reply = ollama.Client(host=config.ollama_host, timeout=timeout_s).chat(
                model=config.model,
                messages=messages,
                format=schema,
                think=False,
                stream=False,
                keep_alive="24h",
                options={"temperature": 0, "seed": config.seed, "num_ctx": config.num_ctx, "num_predict": PLAN_TOKENS if schema else TEXT_TOKENS},
            )
        except httpx.TimeoutException as exc:
            raise LLMError(str(exc), code="llm_timeout") from exc
        except ollama.ResponseError as exc:
            raise LLMError(exc.error, code="llm_model_missing" if exc.status_code == 404 else "llm_unavailable") from exc
        except (ConnectionError, httpx.HTTPError) as exc:
            raise LLMError(str(exc), code="llm_unavailable") from exc
        tokens = reply.prompt_eval_count or 0
        if tokens > config.num_ctx * 0.9:
            logger.warning("The prompt has %s tokens of %s: Ollama cuts a longer one without an error", tokens, config.num_ctx)
        counters = {k: getattr(reply, k, None) for k in ("prompt_eval_count", "eval_count", "prompt_eval_duration", "eval_duration", "load_duration")}
        return LLMReply(reply.message.content or "", reply.done_reason != "length", counters)

    def digest(self) -> str:
        """The digest the server really has, so a trace says which weights answered. Asked once per process."""
        key = (self.config.ollama_host, self.config.model)
        if key not in _digests:
            try:
                models = ollama.Client(host=self.config.ollama_host, timeout=5).list().models
            except Exception:  # an unknown digest must not cost the user the answer
                return self.config.model_digest
            _digests[key] = next((m.digest for m in models if m.model == self.config.model), "") or self.config.model_digest
        return _digests[key]
