"""Local-model request shape (PS-62).

Why each case exists: the system prompt must be first and never dropped by the
window (that is the 4096-token truncation PS-61 measured), the window must take
the NEWEST turns, and the options must state a context size, because leaving it
to Ollama is what cut the profile off.

    python3 tests/test_ollama_prompt.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ollama_prompt import (  # noqa: E402
    DEFAULT_HISTORY_LIMIT,
    DEFAULT_NUM_CTX,
    build_messages,
    chat_options,
)

failures = []


def check(name, got, want):
    if got != want:
        failures.append(f"{name}: got {got!r}, want {want!r}")
        print(f"FAIL {name}")
    else:
        print(f"ok   {name}")


SYSTEM = "You are Project Sunday."
HISTORY = [{"role": "user", "content": f"m{i}"} for i in range(1, 26)]

check("system prompt is first", build_messages(SYSTEM, [], "hi")[0],
      {"role": "system", "content": SYSTEM})
check("the new message is last", build_messages(SYSTEM, [], "hi")[-1],
      {"role": "user", "content": "hi"})

windowed = build_messages(SYSTEM, HISTORY, "now", limit=6)
check("the window keeps the newest turns", [m["content"] for m in windowed[1:-1]],
      ["m20", "m21", "m22", "m23", "m24", "m25"])
check("and the system prompt is still first", windowed[0]["content"], SYSTEM)
check("default window matches the constant", len(build_messages(SYSTEM, HISTORY, "x")),
      DEFAULT_HISTORY_LIMIT + 2)

check("a role other than user is sent as assistant",
      build_messages(SYSTEM, [{"role": "assistant", "content": "a"}], "q")[1],
      {"role": "assistant", "content": "a"})
check("a blank turn is dropped",
      [m["content"] for m in build_messages(SYSTEM, [{"role": "user", "content": "  "}], "q")],
      [SYSTEM, "q"])
check("a missing role is treated as assistant",
      build_messages(SYSTEM, [{"content": "c"}], "q")[1]["role"], "assistant")

check("options carry a context size", chat_options()["num_ctx"], DEFAULT_NUM_CTX)
check("options carry the low temperature", chat_options()["temperature"], 0.2)
check("options can be overridden", chat_options(num_ctx=4096, temperature=0.5),
      {"num_ctx": 4096, "temperature": 0.5})

print()
if failures:
    print(f"{len(failures)} failure(s)")
    for f in failures:
        print(" -", f)
    sys.exit(1)
print("all checks passed")
