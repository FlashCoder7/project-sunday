"""PS-82: a slow Gemini round cascades to the next tier and is still counted."""
import asyncio, os, sys, time
from types import SimpleNamespace as NS
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for k, v in {"SUPABASE_URL": "http://localhost", "SUPABASE_SERVICE_ROLE_KEY": "t", "GEMINI_API_KEY": "t"}.items():
    os.environ.setdefault(k, v)
import router
from config import GEMINI_MODEL, GEMINI_LITE_MODEL

counted = []

async def fake_pick(client, user_id, prefer_lite=False, **kw):
    return GEMINI_LITE_MODEL if prefer_lite else GEMINI_MODEL

called = []

async def fake_count(client, user_id, model):
    counted.append(model)

class FakeModels:
    def generate_content(self, model, contents, config):
        called.append(model)
        if model == GEMINI_MODEL:
            time.sleep(1.0)          # slower than the test timeout
        part = NS(text="hello from " + model, function_call=None)
        return NS(candidates=[NS(content=NS(parts=[part]), finish_reason=None)])

router.pick_model = fake_pick
router.check_and_increment = fake_count
router.genai.Client = lambda api_key: NS(models=FakeModels())
router.GEMINI_CALL_TIMEOUT = 0.3

out = asyncio.run(router.route_turn(None, [], "u", "k", thinking_level="low"))
assert out["status"] == "ok" and out["model_used"] == GEMINI_LITE_MODEL, out
assert counted == [GEMINI_MODEL, GEMINI_LITE_MODEL], counted   # the timed-out call is counted

# The next round skips Flash entirely while the cooldown runs.
called.clear(); counted.clear()
out = asyncio.run(router.route_turn(None, [], "u", "k", thinking_level="low"))
assert called == [GEMINI_LITE_MODEL] and counted == [GEMINI_LITE_MODEL], (called, counted)

# Once it expires, Flash is tried first again.
router._flash_cooldown_until = 0.0
called.clear()
asyncio.run(router.route_turn(None, [], "u", "k", thinking_level="low"))
assert called[0] == GEMINI_MODEL, called
print("✓ call timeout tests passed")
