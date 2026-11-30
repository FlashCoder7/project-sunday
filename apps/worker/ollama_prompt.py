"""What a local-model request carries (PS-62, from PS-61's measurements).

Three findings drive this file, all measured on the laptop:

- Ollama's default window is 4096 tokens, and the system prompt alone is about
  450. Twenty messages push past it, Ollama keeps the tail, and the start — the
  profile and the learned rules — is what gets cut. `num_ctx` must be explicit.
- qwen3.5 spends the whole token budget in `thinking` unless `think=False`, and
  then returns an empty message.
- Temperature 0.2 followed the rules better than 0.9 in the twelve fixed
  prompts, at the same speed.

Pure on purpose: no config import, no client, no database, so the windowing and
the options can be tested without Ollama.
"""

DEFAULT_NUM_CTX = 8192
DEFAULT_TEMPERATURE = 0.2
DEFAULT_HISTORY_LIMIT = 20


def build_messages(
    system_prompt: str,
    history: list[dict],
    message: str,
    limit: int = DEFAULT_HISTORY_LIMIT,
) -> list[dict]:
    """System prompt first, then the last `limit` turns, then the new message.

    A history row whose content is blank is skipped rather than sent: it costs
    tokens and carries nothing. Roles other than "user" are sent as assistant,
    which matches the messages table's two roles.
    """
    messages = [{"role": "system", "content": system_prompt}]
    for row in history[-limit:] if limit > 0 else []:
        content = row.get("content") or ""
        if not content.strip():
            continue
        role = "user" if row.get("role") == "user" else "assistant"
        messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": message})
    return messages


def chat_options(
    num_ctx: int = DEFAULT_NUM_CTX,
    temperature: float = DEFAULT_TEMPERATURE,
) -> dict:
    """The options Ollama needs spelled out, not left to its defaults."""
    return {"num_ctx": int(num_ctx), "temperature": float(temperature)}
