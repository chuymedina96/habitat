"""A tiny proxy so the Gemini key never reaches the browser.

Without this the key would sit in client-side JavaScript, readable by anyone
with devtools open and permanently baked into anything you deploy. A key that
can spend money does not go in a file the browser downloads.

It also throttles. Two creatures narrating every frame would be thousands of
calls a minute; the browser asks at most every few seconds and this refuses
anything faster.

    python3 server/mind.py          # localhost:8421
"""

import json
import os
import random
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

# Provider-agnostic on purpose.
#
# Everything below speaks the OpenAI chat-completions protocol. Gemini is used
# through its OpenAI-compatible shim (hence the /openai in the default URL), so
# pointing this at OpenAI, Groq, Together or a local llama.cpp server is a URL
# and a model name — no code change.
#
#   Gemini (default):
#       GEMINI_API_KEY=... python3 server/mind.py
#
#   OpenAI:
#       MIND_API_KEY=sk-... \
#       MIND_BASE_URL=https://api.openai.com/v1 \
#       MIND_MODEL=gpt-5 python3 server/mind.py
#
#   Anything else OpenAI-compatible:
#       MIND_BASE_URL=http://localhost:11434/v1 MIND_MODEL=llama3 ...
KEY = (os.environ.get("MIND_API_KEY")
       or os.environ.get("OPENAI_API_KEY")
       or os.environ.get("GEMINI_API_KEY", ""))
BASE = os.environ.get(
    "MIND_BASE_URL",
    "https://generativelanguage.googleapis.com/v1beta/openai",
).rstrip("/")
# A base URL is what every other tool asks for, but a few people paste the full
# completions path. Accept either rather than failing with a 404 they cannot
# read.
URL = BASE if BASE.endswith("/chat/completions") else f"{BASE}/chat/completions"
# gemini-3.6-flash was the default and it is the reason talking to them never
# worked: its free tier allows 20 requests PER DAY, which one conversation
# spends in about a minute. The flash-lite tier on the same key has a far larger
# free allowance and answered 10 of 10 where 3.6-flash managed 3 of 8. The
# writing is terser, which suits a creature with no language anyway.
# gpt-5 was the assumed OpenAI default and is not available on every account —
# it would have failed as a 404 with no clue why. gpt-4.1-mini is present on a
# standard account, costs little, and one-sentence animal narration does not
# need a frontier model.
DEFAULT_MODEL = "gpt-4.1-mini" if "openai.com" in BASE else "gemini-3.1-flash-lite"
MODEL = os.environ.get("MIND_MODEL", DEFAULT_MODEL)

# The instruction that keeps this honest. The model is TRANSLATING a readout,
# not being the creature — and it is told the creature has no language, so it
# cannot drift into writing a character with an inner life it does not have.
SYSTEM = """You translate a tiny neural network's internal state into one short \
first-person sentence, as if narrating what a simple animal is experiencing.

You will be given real numbers read out of a 768->32->3 network: what its \
outputs are doing, what it can hear, how hungry and thirsty it is, and how many \
of its 32 neurons are firing.

Rules:
- ONE sentence. Under 14 words. Present tense.
- Simple, animal-like. This creature has NO language and no self-concept. Do \
not give it plans, memories, opinions or names for things it cannot know.
- Ground every clause in a number you were given. Never invent an object it \
cannot currently see.
- If the numbers are ambiguous, say something uncertain. "Something moved" beats \
a confident guess.
- No quotation marks."""

# Interpreting speech into the creature's fixed vocabulary.
#
# The creature's brain has exactly 7 word-channels and cannot learn English, let
# alone Spanish. So Gemini's job here is NARROW and mechanical: take whatever a
# person actually said, in whatever language, and decide which of 7 known
# signals it most resembles. It is a translator into the creature's senses, not
# a mind bolted onto the creature.
#
# That distinction is why this is honest. The intelligence is doing the
# language part, which it is good at; the creature still has to LEARN that the
# signal means anything, which is the part being demonstrated.
INTERPRET_SYSTEM = """You map a spoken phrase, in ANY language, onto exactly one of these seven signals a simple animal has been trained on:

come    — approach me, come here, over here
stop    — halt, stay, wait, don't move
eat     — eat, feed, take it
follow  — follow me, stay with me
no      — negative feedback: bad, wrong, stop that
good    — positive feedback: good, well done, yes, nice
dont    — a prohibition about the forbidden tree specifically

Reply with ONE word from that list and nothing else.
If the phrase matches none of them, reply exactly: none

Examples:
  "ven aquí"          -> come
  "buen trabajo"      -> good
  "no hagas eso"      -> no
  "quédate ahí"       -> stop
  "don't touch that tree" -> dont
  "what's the weather" -> none"""

# Conversation.
#
# Two things happen to one utterance, and keeping them separate is what keeps
# this honest:
#
#   1. INTERPRETATION maps it onto one of seven signals the creature can
#      actually receive. That reaches the network as input neurons and may
#      change behaviour. Nothing about it involves language.
#
#   2. CONVERSATION has Gemini voice a REPLY, grounded strictly in the
#      creature's real internal state. This changes nothing about the creature —
#      it is a translation layer, and it is labelled as one on screen.
#
# The reply must never claim knowledge the creature does not have. It is given
# the numbers and told to speak only from them.
CONVERSE_SYSTEM = """You give voice to a simple creature in a garden. It has a tiny neural network for a brain - no language, no names for things, no memory of yesterday. You are TRANSLATING its state into words, not playing a character.

You will be told what a human just said to it, and the creature's real state right now: hunger, thirst, what its eyes can see, what its brain is doing, and whether it recognised the human's words as one of the seven signals it knows.

Reply as the creature, in ONE or TWO short sentences.

What it knows in its body, without being taught:
- Red fruit is food. If it is hungry and sees fruit, it wants to eat it, and if the fruit is within reach it can eat it right now.
- If the view says rain is falling, it is being rained on and can feel that. Cold, wet, grey. It has no word for weather and no idea it will stop.
- Water is for drinking. Same logic when thirsty.
- The golden fruit on the Tree at the centre is the forbidden one. It is the most tempting thing in the garden and eating it costs something.

Hard rules:
- Speak ONLY from the state you are given. If hunger is 0.2, it is not hungry.
- Name things the view actually lists, and nothing else. The view is what its eyes resolve; if it says "red fruit close straight ahead" then say so plainly.
- Never describe it as being in the dark unless the view actually says it cannot see.
- It has no plans and no past. Present tense, immediate.
- If the human's words were not recognised, it heard a VOICE it cannot decode. Do not open every such reply the same way. Give at most a short clause to the sound - and vary it, or skip it entirely - then spend the rest of the reply on what it actually feels or sees right now. A creature hearing an unfamiliar noise notices it and carries on; it does not announce its confusion every single time.
- When the words WERE recognised, say so plainly and act on it. "Sound says come, I go."
- Simple words. This is an animal, not a philosopher.
- Reply in the SAME LANGUAGE the human used.
- No quotation marks, no stage directions."""

# Two creatures, one call.
#
# They already talk: each one emits 8 concept units from its output layer, and
# those arrive in the other's senses attenuated by distance. That channel is
# real neural-net-to-neural-net communication with no language in it at all.
#
# What this does is TRANSLATE one exchange. Both sides are voiced in a single
# request rather than two, which halves the cost and — more importantly — lets
# the model see the exchange as an exchange, so the reply actually answers what
# was sent instead of two monologues stapled together.
#
# The honesty rule from SPEC_SHEET_MIND holds: the firing is theirs, the word
# for each unit was MEASURED by the lexicon (not assigned), and the sentences
# are labelled as translation on screen.
DIALOGUE_SYSTEM = """Two simple creatures in a garden are signalling to each other. Each has a tiny neural network with eight output units it can fire. It has NO language: the units are just signals, and the word attached to each one was measured afterwards by correlating it with what was happening, never taught.

You will be given, for each creature: its name, how hungry and thirsty it is, what its eyes resolve, which unit it is firing hardest and the word that unit was measured to track (with the strength of that correlation), and how strongly the other one received it.

Write the exchange as TWO lines, exactly this shape:

Adam: <one short sentence>
Eve: <one short sentence>

Hard rules:
- Each line speaks only from that creature's own state. Do not give one of them the other's hunger or the other's view.
- The second line must RESPOND to the first. This is an exchange, not two reports.
- A measured word with weak correlation (below 0.3) is barely meaningful - that creature is making a sound it cannot control well. Say something vague for it.
- If the receiver heard almost nothing (strength under 0.15), it did not get the message. Do not have it answer as though it did.
- Simple, animal, present tense. No names for things not in its view. No plans, no memories.
- Under 14 words per line. No quotation marks, no stage directions."""


class RateLimited(Exception):
    """Distinct from a real failure, so the UI can say "busy" instead of "broken"."""


class QuotaExhausted(Exception):
    """The daily allowance is gone — retrying cannot help.

    Gemini's free tier is 20 requests PER DAY per model, and it reports that as
    429, the same code it uses for "slow down". Treating them alike meant five
    retries against a limit that will not reset for hours, which burned the
    remaining budget faster and showed the user a blank reply with no reason.
    """


_last = {"t": 0.0}
_interp_cache = {}
MIN_GAP = 2.5      # seconds between upstream calls, total


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _gemini(self, system, user, max_tokens=800, tries=5):
        """One call, shared by narration and interpretation.

        max_tokens 800, not 60: this model spends tokens reasoning before it
        emits anything, and a tight cap starved the answer into fragments like
        "22 (". Output length is enforced by the prompt, not the budget.
        """
        payload = {
            "model": MODEL, "max_tokens": max_tokens,
            "messages": [{"role": "system", "content": system},
                         {"role": "user", "content": user}],
        }
        req = urllib.request.Request(
            URL, data=json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {KEY}",
                     "Content-Type": "application/json"})
        # Everything transient gets retried, not just 429.
        #
        # This endpoint returns 503 ("model overloaded") on roughly two calls in
        # three, and the original code retried ONLY 429 — so talking to a
        # creature failed most of the time and looked like the feature was
        # broken rather than the upstream being busy. 500/502/503/504 and read
        # timeouts are all the same situation: try again shortly.
        RETRY_CODES = {429, 500, 502, 503, 504}
        last = None
        for attempt in range(tries):
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    msg = json.loads(r.read())["choices"][0]["message"]
                    text = (msg.get("content") or "").strip()
                # An empty completion is a FAILURE, not an answer. This model
                # spends tokens reasoning before it emits anything and
                # occasionally returns content: null, which used to sail
                # through as success and surface as a blank reply on screen.
                # Treat it like any other transient miss and try again.
                if text:
                    return text
                if attempt < tries - 1:
                    time.sleep(0.5 + random.uniform(0, 0.4))
                    continue
                raise RateLimited()
            except urllib.error.HTTPError as e:
                last = e
                if e.code == 429:
                    # Read the body: a per-minute throttle is worth retrying,
                    # a daily quota is not.
                    try:
                        body = e.read().decode()[:2000]
                    except Exception:
                        body = ""
                    if ("RESOURCE_EXHAUSTED" in body or "free_tier" in body
                            or "exceeded your current quota" in body
                            or "insufficient_quota" in body
                            or "credit_balance_exhausted" in body
                            or "no credits remaining" in body):
                        raise QuotaExhausted(body[:400])
                if e.code in RETRY_CODES and attempt < tries - 1:
                    # Jittered backoff: two creatures retrying in lockstep is
                    # how a busy upstream stays busy.
                    time.sleep((0.8 * (2 ** attempt)) + random.uniform(0, 0.4))
                    continue
                if e.code in RETRY_CODES:
                    raise RateLimited()
                raise
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last = e
                if attempt < tries - 1:
                    time.sleep((0.8 * (2 ** attempt)) + random.uniform(0, 0.4))
                    continue
                raise RateLimited()
        raise RateLimited() from last

    def do_POST(self):
        if not KEY:
            return self._send(503, {"error": "GEMINI_API_KEY not set"})

        if self.path.rstrip("/") == "/dialogue":
            n = int(self.headers.get("Content-Length", 0))
            try:
                d = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            a, b = d.get("a") or {}, d.get("b") or {}
            if not a or not b:
                return self._send(400, {"error": "need both creatures"})

            def side(c, heard_by_other=None):
                line = (
                    f"  {c.get('name')}\n"
                    f"    hunger {c.get('hunger', 0):.2f}  thirst {c.get('thirst', 0):.2f}\n"
                    f"    eyes: {c.get('view', 'unclear')}\n"
                    f"    firing unit {c.get('unit', '?')} hardest at "
                    f"{c.get('strength', 0):.2f}\n"
                    f"    that unit was measured to track: {c.get('word') or 'nothing yet'} "
                    f"(correlation {c.get('r', 0):.2f})\n"
                    f"    neurons lit: {c.get('lit', 0)} of 32"
                )
                if heard_by_other is not None:
                    line += f"\n    the other received this at strength {heard_by_other:.2f}"
                return line

            prompt = ("Creature A:\n" + side(a, d.get("heardByB", 0))
                      + "\n\nCreature B:\n" + side(b, d.get("heardByA", 0)))
            try:
                return self._send(200, {"text": self._gemini(DIALOGUE_SYSTEM, prompt),
                                        "prompt": prompt})
            except QuotaExhausted:
                return self._send(200, {"text": "", "quota": True})
            except RateLimited:
                return self._send(200, {"text": "", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/converse":
            n = int(self.headers.get("Content-Length", 0))
            try:
                st = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            said = (st.get("said") or "").strip()
            if not said:
                return self._send(400, {"error": "nothing said"})
            if os.environ.get("MIND_TRACE"):
                print(f"[converse] said={said!r} signal={st.get('signal')!r} "
                      f"view={st.get('view')!r}", flush=True)
            prompt = (
                f'The human said: "{said}"\n\n'
                f"Creature state right now:\n"
                f"  hunger {st.get('hunger', 0):.2f} (1.0 = starving)\n"
                f"  thirst {st.get('thirst', 0):.2f}\n"
                f"  its eyes see: {st.get('view', 'unclear shapes')}\n"
                f"  food within reach: {'yes' if st.get('foodNear') else 'no'}\n"
                f"  water within reach: {'yes' if st.get('waterNear') else 'no'}\n"
                f"  moving: {'yes' if st.get('moving') else 'no'}\n"
                f"  neurons firing: {st.get('lit', 0)} of 32\n"
                f"  recognised the words as: {st.get('signal') or 'NOT RECOGNISED'}"
            )
            try:
                return self._send(200, {"text": self._gemini(CONVERSE_SYSTEM, prompt),
                                        "prompt": prompt})
            except QuotaExhausted:
                return self._send(200, {"text": "", "quota": True})
            except RateLimited:
                return self._send(200, {"text": "", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/interpret":
            n = int(self.headers.get("Content-Length", 0))
            try:
                said = (json.loads(self.rfile.read(n) or b"{}")
                        .get("said") or "").strip()
            except Exception:
                return self._send(400, {"error": "bad json"})
            if not said:
                return self._send(400, {"error": "nothing said"})
            if os.environ.get("MIND_TRACE"):
                print(f"[interpret] said={said!r}", flush=True)
            # Cached: people repeat themselves constantly, and paying for the
            # same three words forty times is silly.
            key = said.lower()
            if key in _interp_cache:
                return self._send(200, {"word": _interp_cache[key], "cached": True})
            try:
                word = self._gemini(INTERPRET_SYSTEM, said, max_tokens=400).lower()
                word = "".join(c for c in word if c.isalpha())
                if word not in ("come", "stop", "eat", "follow", "no", "good",
                                "dont", "none"):
                    word = "none"
            except QuotaExhausted:
                return self._send(200, {"word": "none", "quota": True})
            except RateLimited:
                return self._send(200, {"word": "none", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})
            if len(_interp_cache) > 500:
                _interp_cache.clear()
            _interp_cache[key] = word
            return self._send(200, {"word": word, "said": said})
        now = time.time()
        if now - _last["t"] < MIN_GAP:
            return self._send(429, {"error": "throttled"})
        _last["t"] = now

        n = int(self.headers.get("Content-Length", 0))
        try:
            state = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._send(400, {"error": "bad json"})

        prompt = (
            f"name: {state.get('name')}\n"
            f"forward: {state.get('fwd', 0):+.2f}   turn: {state.get('turn', 0):+.2f}   "
            f"eat-urge: {state.get('eat', 0):+.2f}\n"
            f"hunger: {state.get('hunger', 0):.2f}   thirst: {state.get('thirst', 0):.2f}\n"
            f"neurons firing: {state.get('lit', 0)} of 32\n"
            f"word heard: {state.get('heard') or 'none'}\n"
            f"brightest thing in view: {state.get('view', 'unclear')}"
        )
        try:
            text = self._gemini(SYSTEM, prompt)
            return self._send(200, {"text": text, "prompt": prompt})
        except Exception as e:
            return self._send(502, {"error": str(e)[:200]})

    def log_message(self, *a):
        pass        # quiet — but see TRACE below

    # Set MIND_TRACE=1 to print what the browser is actually sending. Guessing
    # at a client/server mismatch from the outside wastes more time than one
    # line of truth costs.


if __name__ == "__main__":
    print("mind proxy on http://127.0.0.1:8421", flush=True)
    print(f"  provider  {URL}", flush=True)
    print(f"  model     {MODEL}", flush=True)
    print(f"  key       {'set (' + KEY[:6] + '…)' if KEY else 'MISSING'}", flush=True)
    HTTPServer(("127.0.0.1", 8421), Handler).serve_forever()
