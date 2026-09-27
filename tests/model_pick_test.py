"""Which model ends up doing the thinking.

This is a heuristic that chooses, at runtime, which model decides what the
creatures do — so when it is wrong the whole simulation gets quietly dumber and
nothing on screen says why. It is also the kind of code that reads as obviously
correct and is not: the first version scored "mini" as a BONUS and therefore
ranked gpt-5-mini above gpt-6-astra, the exact inversion of its purpose.

Substring scoring is deliberate. Every hardcoded model name in mind.py has gone
stale once already — gpt-5 was a default on accounts that had none, and
gemini-3.6-flash was a default whose free tier allowed 20 calls a day. Names rot;
families and tiers do not. But a heuristic without a test is a guess, so these
pin the orderings that actually matter.
"""
import importlib.util
import os
import sys

os.environ["MIND_API_KEY"] = "sk-test"
os.environ["MIND_BASE_URL"] = "https://api.openai.com/v1"
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "mind", os.path.join(HERE, "..", "server", "mind.py"))
mind = importlib.util.module_from_spec(spec)
sys.modules["mind"] = mind
spec.loader.exec_module(mind)

score, pick = mind.plan_score, lambda ms: max(
    [m for m in ms if mind.plan_score(m) >= 0], key=mind.plan_score)

passed = failed = 0


def ok(name, cond):
    global passed, failed
    if cond:
        passed += 1
        print(f"    ok    {name}")
    else:
        failed += 1
        print(f"    FAIL  {name}")


print("\n  THINGS THAT CANNOT PLAN AT ALL\n")
# A near-miss here is what makes a heuristic untrustworthy: an embedding model
# outscoring a real one would be chosen, and every call would fail.
for junk in ["text-embedding-3-large", "text-embedding-004", "dall-e-3",
             "whisper-1", "tts-1-hd", "omni-moderation-latest", "aqa",
             "imagen-3.0", "gpt-4o-realtime-preview", "sora-2",
             "gpt-4o-transcribe", "rerank-v1", "gpt-audio"]:
    ok(f"{junk} is excluded outright", score(junk) < 0)

print("\n  A SMALLER MODEL NEVER WINS ON SIZE\n")
# The bug this file exists for.
ok("gpt-6-astra beats gpt-5-mini", score("gpt-6-astra") > score("gpt-5-mini"))
ok("gpt-5 beats gpt-5-mini", score("gpt-5") > score("gpt-5-mini"))
ok("gpt-5-mini beats gpt-5-nano", score("gpt-5-mini") > score("gpt-5-nano"))
ok("gemini pro beats gemini flash", score("gemini-3.1-pro") > score("gemini-3.1-flash"))
ok("gemini flash beats flash-lite",
   score("gemini-3.1-flash") > score("gemini-3.1-flash-lite"))
ok("flash-lite is the worst real option it would pick",
   pick(["gemini-3.1-flash-lite", "gemini-3.1-flash"]) == "gemini-3.1-flash")

print("\n  A NEWER GENERATION BEATS AN OLDER FLAGSHIP\n")
# This has to dominate the tier bonus, or a stale flagship outranks every current
# model forever and the upgrade path is permanently blocked.
ok("gpt-6 beats gpt-5", score("gpt-6-astra") > score("gpt-5"))
ok("gpt-5 beats gpt-4.1", score("gpt-5") > score("gpt-4.1"))
ok("gemini 3.1 beats gemini 2.5", score("gemini-3.1-flash") > score("gemini-2.5-flash"))
ok("minor versions order too", score("gpt-4.2") > score("gpt-4.1"))

print("\n  ROLLING ALIASES OVER PINNED SNAPSHOTS\n")
# A dated snapshot is a duplicate that gets retired; the alias keeps working.
ok("the alias beats its own dated snapshot",
   score("gpt-6-astra") > score("gpt-6-astra-2026-08-01"))
ok("and previews are ranked below stable",
   score("gemini-3.1-pro") > score("gemini-3.1-pro-preview"))

print("\n  REALISTIC ACCOUNT LISTINGS\n")
ok("a full OpenAI listing picks gpt-6-astra",
   pick(["gpt-4.1-mini", "gpt-4.1", "gpt-6-astra", "gpt-5", "gpt-5-mini",
         "o3-mini", "gpt-6-astra-2026-08-01", "gpt-4.1-nano",
         "text-embedding-3-large", "dall-e-3", "whisper-1"]) == "gpt-6-astra")
ok("a full Gemini listing picks pro",
   pick(["gemini-3.1-flash-lite", "gemini-3.1-flash", "gemini-3.1-pro",
         "gemini-2.5-flash", "gemini-3.1-pro-preview", "aqa",
         "text-embedding-004"]) == "gemini-3.1-pro")
# A free Gemini key may list only the cheap tier. It must still choose something
# usable rather than nothing.
ok("a cheap-only key still picks a usable model",
   pick(["gemini-3.1-flash-lite", "text-embedding-004"]) == "gemini-3.1-flash-lite")

print("\n  AN EXPLICIT SETTING IS NEVER OVERRIDDEN\n")
os.environ["MIND_PLAN_MODEL"] = "some-exact-model"
spec2 = importlib.util.spec_from_file_location(
    "mind2", os.path.join(HERE, "..", "server", "mind.py"))
mind2 = importlib.util.module_from_spec(spec2)
sys.modules["mind2"] = mind2
spec2.loader.exec_module(mind2)
chosen, why = mind2.choose_plan_model()
ok("MIND_PLAN_MODEL wins outright", chosen == "some-exact-model")
ok("and it says that is why", "explicitly" in why)
del os.environ["MIND_PLAN_MODEL"]

print(f"\n  {passed} passed, {failed} failed\n")
sys.exit(1 if failed else 0)
