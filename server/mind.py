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

_last = {"t": 0.0}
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

    def do_POST(self):
        if not KEY:
            return self._send(503, {"error": "GEMINI_API_KEY not set"})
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
        payload = {
            "model": MODEL,
            # 60 was truncating to fragments like "22 (". This model spends
            # tokens reasoning before it emits anything, so a tight cap starves
            # the actual answer. The one-sentence limit is enforced by the
            # prompt, not by the budget.
            "max_tokens": 800,
            "messages": [{"role": "system", "content": SYSTEM},
                         {"role": "user", "content": prompt}],
        }
        req = urllib.request.Request(
            URL, data=json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {KEY}",
                     "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.loads(r.read())
            text = data["choices"][0]["message"]["content"].strip()
            return self._send(200, {"text": text, "prompt": prompt})
        except Exception as e:
            return self._send(502, {"error": str(e)[:200]})

    def log_message(self, *a):
        pass        # quiet


if __name__ == "__main__":
    print(f"mind proxy on http://127.0.0.1:8421  model={MODEL}  "
          f"key={'set' if KEY else 'MISSING'}")
    HTTPServer(("127.0.0.1", 8421), Handler).serve_forever()
