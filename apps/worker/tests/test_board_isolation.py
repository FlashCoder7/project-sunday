"""The board's fetched text is untrusted, so board code must never reach the
places where text becomes an instruction or a chat message: the brain, the
profile, `messages`, `action_queue`. See docs/design/board.md.

Scans every module under apps/worker/board/ (once PS-16 creates it) for
imports of those executors and for table names in client calls. The check
itself is exercised on known-bad and known-good snippets first, so an empty
board directory cannot make a broken checker look green.

    python3 tests/test_board_isolation.py
"""
import ast
import os
import re
import sys

FORBIDDEN_MODULES = {"executors.brain_ops", "executors.profile_ops", "summariser"}
FORBIDDEN_NAMES = {"brain_learn", "update_profile", "execute_action"}
FORBIDDEN_TABLES = re.compile(
    r"""['"](brain_directives|user_profile|messages|action_queue|agent_turns)['"]""")

failures = []


def violations(source: str) -> list[str]:
    found = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if mod in FORBIDDEN_MODULES or any(a.name in FORBIDDEN_NAMES for a in node.names):
                found.append(f"imports {mod}")
        elif isinstance(node, ast.Import):
            found += [f"imports {a.name}" for a in node.names if a.name in FORBIDDEN_MODULES]
    found += [f"touches table {m}" for m in FORBIDDEN_TABLES.findall(source)]
    return found


def check(label, cond):
    if cond:
        print(f"  ok  {label}")
    else:
        failures.append(label)


check("catches an executor import", bool(violations("from executors.brain_ops import brain_learn")))
check("catches a profile import", bool(violations("from executors.profile_ops import update_profile")))
check("catches a plain import of the summariser", bool(violations("import summariser")))
check("catches a write to messages", bool(violations("client.table('messages').insert({})")))
check("catches a write to action_queue", bool(violations('client.table("action_queue").insert({})')))
check("allows the board's own tables",
      not violations("client.table('board_items').upsert([])\nimport asyncio\nfrom utils import row"))

board_dir = os.path.join(os.path.dirname(__file__), "..", "board")
scanned = 0
for root, _, files in os.walk(board_dir):
    for name in files:
        if name.endswith(".py"):
            path = os.path.join(root, name)
            with open(path, encoding="utf-8") as fh:
                bad = violations(fh.read())
            scanned += 1
            check(f"{os.path.relpath(path, board_dir)} is isolated" + (f" ({bad})" if bad else ""), not bad)
print(f"  scanned {scanned} board module(s)")

if failures:
    print("\nFAILED:\n  " + "\n  ".join(failures))
    sys.exit(1)
print("\n✓ board isolation tests passed")
