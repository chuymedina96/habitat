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
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

KEY = os.environ.get("GEMINI_API_KEY", "")
MODEL = os.environ.get("MIND_MODEL", "gemini-3.6-flash")
URL = ("https://generativelanguage.googleapis.com/v1beta/openai/"
       "chat/completions")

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

Hard rules:
- Speak ONLY from the state you are given. If hunger is 0.2, it is not hungry.
- It cannot name things it has not been told it can see. No "apple", no "river" unless the view mentions it.
- It has no plans and no past. Present tense, immediate.
- If the human's words were not recognised, it heard a sound and nothing more - say something confused, not something clever.
- Simple words. This is an animal, not a philosopher.
- Reply in the SAME LANGUAGE the human used.
- No quotation marks, no stage directions."""

class RateLimited(Exception):
    """Distinct from a real failure, so the UI can say "busy" instead of "broken"."""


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

    def _gemini(self, system, user, max_tokens=800, tries=3):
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
        # 429 is routine on a free tier, not an outage. Back off and retry
        # rather than surfacing "Too Many Requests" to someone who is just
        # talking to a creature.
        for attempt in range(tries):
            try:
                with urllib.request.urlopen(req, timeout=20) as r:
                    return json.loads(r.read())["choices"][0]["message"]["content"].strip()
            except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < tries - 1:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise RateLimited() if e.code == 429 else e
        raise RateLimited()

    def do_POST(self):
        if not KEY:
            return self._send(503, {"error": "GEMINI_API_KEY not set"})

        if self.path.rstrip("/") == "/converse":
            n = int(self.headers.get("Content-Length", 0))
            try:
                st = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            said = (st.get("said") or "").strip()
            if not said:
                return self._send(400, {"error": "nothing said"})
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
        pass        # quiet


if __name__ == "__main__":
    print(f"mind proxy on http://127.0.0.1:8421  model={MODEL}  "
          f"key={'set' if KEY else 'MISSING'}")
    HTTPServer(("127.0.0.1", 8421), Handler).serve_forever()
