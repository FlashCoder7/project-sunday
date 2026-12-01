"""update_profile refuses a write that would push the profile past PROFILE_MAX_CHARS.

    python3 tests/test_profile_cap.py
"""
import asyncio
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(__file__))
from _harness import setup  # noqa: E402
setup()

import executors.profile_ops as ops  # noqa: E402
from config import PROFILE_MAX_CHARS  # noqa: E402


class Chain:
    def __init__(self, store, content):
        self.store, self.content = store, content
    def __getattr__(self, name):
        def call(*a, **k):
            if name == "upsert":
                self.store.append(a[0]["content"])
            return self
        return call
    def execute(self):
        return SimpleNamespace(data={"content": self.content})


class Client:
    def __init__(self, content):
        self.content, self.saved = content, []
    def table(self, _):
        return Chain(self.saved, self.content)


ops.fetch_and_cache_profile = lambda c: None
failures = []

ok = Client("## Home\n- lives in Sydney\n")
asyncio.run(ops.update_profile(ok, "u", "Home", "likes trains"))
if not ok.saved or "likes trains" not in ok.saved[0]:
    failures.append("small write should be saved")

full = Client("x" * PROFILE_MAX_CHARS)
try:
    asyncio.run(ops.update_profile(full, "u", "Home", "one more fact"))
    failures.append("over-cap write should raise")
except ValueError:
    if full.saved:
        failures.append("over-cap write must not be saved")

print("FAIL\n" + "\n".join(failures) if failures else "ok")
sys.exit(1 if failures else 0)
