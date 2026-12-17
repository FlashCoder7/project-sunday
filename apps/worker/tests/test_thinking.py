"""choose_thinking_level: pure rules, no model call.   python3 tests/test_thinking.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from thinking import choose_thinking_level as c

cases = [
    (("hi",), "minimal"),
    (("what is on my calendar tomorrow?",), "low"),
    (("plan my week around the dentist and the Thursday trip",), "medium"),
    (("x " * 70,), "medium"),
    (("/think high what time is it",), "high"),
    (("/deep review my week",), "high"),
    (("/quick plan a trip",), "minimal"),
    (("plan my week", 1), "low"),            # reading tool results
    (("/think medium ok", 2), "medium"),      # explicit wins on later rounds
    (("tell me about my schedule for next week please", 0, "bogus"), "low"),
]
bad = [(a, c(*a), want) for a, want in cases if c(*a) != want]
print("FAIL " + repr(bad) if bad else "ok")
sys.exit(1 if bad else 0)
