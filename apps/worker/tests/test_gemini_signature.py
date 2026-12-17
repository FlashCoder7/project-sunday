"""Gemini 3 needs the model's thought_signature echoed back with its function call.

The agent loop replays the model turn verbatim, so the SDK must keep that field
when it parses a response. google-genai 1.16.0 did not, and every tool-using
answer failed on round 2 with "Function call is missing a thought_signature".

    python3 tests/test_gemini_signature.py
"""
import sys
from google.genai import types

resp = types.GenerateContentResponse.model_validate({
    "candidates": [{"content": {"role": "model", "parts": [
        {"functionCall": {"name": "calendar_query", "args": {}}, "thoughtSignature": "c2ln"}]}}]
})
part = resp.candidates[0].content.parts[0]
ok = bool(part.thought_signature)
types.ThinkingConfig(thinking_level="low")  # the level the router sends must be accepted
print("ok" if ok else "FAIL: SDK drops thought_signature; upgrade google-genai")
sys.exit(0 if ok else 1)
