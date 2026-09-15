// Hearing.
//
// The important decision, from SPEC_SHEET_MIND §3.2: a spoken word arrives as
// EXTRA INPUT NEURONS, never as a function call.
//
// If "come" moved the creature, your voice would be a remote control and the
// demo would prove nothing. As an input, obedience has to be learned — you can
// watch it ignore you, reinforce with "good", and watch it start complying.
// That failure-then-compliance arc is the entire point.
//
// The word decays over ~2s rather than firing for one frame. A single-frame
// spike is invisible to a network that has no memory, and the creature would
// never have time to act on it.

import { WORDS } from "./brain.js";

export class Ears {
  constructor(onWord, onStatus) {
    this.onStatus = onStatus;
    this.error = null;
    this.heard = new Float32Array(WORDS.length);
    this.lastWord = null;
    this.listening = false;
    this.onWord = onWord || (() => {});
    this.rec = null;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.unsupported = true; return; }
    this.rec = new SR();
    this.rec.continuous = true;
    this.rec.interimResults = false;
    this.rec.lang = "en-US";
    // Every failure mode was silent. Press M, nothing happens, no explanation —
    // which is indistinguishable from the feature not existing. Speech
    // recognition fails for a handful of mundane reasons and the user can fix
    // most of them, but only if told which one it was.
    this.rec.onerror = (e) => {
      this.listening = false;
      this.error = {
        "not-allowed": "microphone blocked — allow it in the address bar",
        "service-not-allowed": "microphone blocked by the browser",
        "no-speech": "didn't catch that — try again",
        "audio-capture": "no microphone found",
        "network": "speech needs a network connection",
        "aborted": "listening stopped",
      }[e.error] || `speech error: ${e.error}`;
      // no-speech is routine, not a failure — keep listening through it.
      if (e.error === "no-speech") { this.listening = true; return; }
      this.onStatus?.(this.error);
    };
    this.rec.onstart = () => { this.error = null; this.onStatus?.("listening…"); };

    this.rec.onresult = (e) => {
      const said = e.results[e.results.length - 1][0].transcript.toLowerCase();
      this.lastSaid = said;
      this.parse(said);      // async; fire and forget
    };
    // Any language. Chrome will still transcribe Spanish reasonably under
    // en-US, but naming it improves the transcript the interpreter receives.
    this.rec.lang = navigator.language || "en-US";
    // Chrome stops listening on its own after a pause; restart or the mic
    // silently dies after the first sentence and looks like a bug.
    this.rec.onend = () => { if (this.listening) try { this.rec.start(); } catch {} };
  }

  // Local keyword match first, Gemini as the fallback.
  //
  // The keyword pass is instant and free and catches most of what people say in
  // English. Gemini only runs when that fails, which is where the value is:
  // "ven aquí", "quédate ahí", "buen trabajo" all land on the right channel
  // without the creature needing to know a single language.
  //
  // Note what Gemini is NOT doing. It maps a phrase onto one of seven signals
  // the creature already has. It does not decide what the creature does — the
  // signal still arrives as an input neuron with no authority, and the creature
  // still has to learn that it means anything.
  async parse(said) {
    // Match on substrings so "don't eat that" and "no no no" both land. A
    // strict equality check fails on almost everything a person actually says.
    let hit = null;
    if (/don'?t|do not/.test(said)) hit = "dont";
    else if (/\bno\b|bad|stop that/.test(said)) hit = "no";
    else if (/good|yes|nice|well done/.test(said)) hit = "good";
    else hit = WORDS.find((w) => said.includes(w)) || null;
    if (!hit) {
      hit = await this.interpret(said);
      if (!hit) {
        if (this.quotaOut) {
          this.onStatus?.("the AI's quota is used up — it can hear you but "
            + "nothing can tell it what you meant");
        } else if (this.interpFailed) {
          this.onStatus?.("the interpreter is unreachable — only the seven "
            + "English keywords will register");
        }
        // Not a known signal — but the creature still HEARD something, and
        // saying nothing back is what made this feel like a command line
        // rejecting input. It answers, confused.
        this.lastMiss = said;
        this.onWord(null, said);
        return;
      }
    }
    this.heard[WORDS.indexOf(hit)] = 1;
    this.lastWord = { word: hit, said, at: performance.now() };
    this.onWord(hit, said);
  }

  async interpret(said) {
    try {
      const r = await fetch("http://127.0.0.1:8421/interpret", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ said }),
      });
      const d = await r.json();
      // A spent quota is NOT "I did not understand you", and conflating them is
      // why this looked like the creature could not recognise language. Every
      // phrase came back as `none` and it answered "a sound, meaning unknown"
      // forever, with nothing on screen saying the interpreter was switched off.
      this.quotaOut = !!d.quota;
      this.interpFailed = !!(d.quota || d.busy || d.error);
      return d.word && d.word !== "none" && WORDS.includes(d.word) ? d.word : null;
    } catch {
      this.interpFailed = true;
      this.quotaOut = false;
      return null;   // mind server down — fall back to keywords only
    }
  }

  toggle() {
    if (this.unsupported) {
      this.error = "this browser has no speech recognition — type instead";
      this.onStatus?.(this.error);
      return false;
    }
    this.listening = !this.listening;
    try {
      this.listening ? this.rec.start() : this.rec.stop();
    } catch (e) {
      // start() throws if already started; harmless, but a real failure here
      // used to vanish.
      this.error = String(e.message || e).slice(0, 80);
      this.onStatus?.(this.error);
    }
    return this.listening;
  }

  // Typing is the path that always works. Speech recognition needs a
  // permission, a network round trip and a browser that supports it; a text
  // box needs none of those, and "I cannot talk to them" should never be true.
  say(text) {
    const t = (text || "").trim();
    if (t) this.parse(t.toLowerCase());
  }

  decay(dt) {
    // ~2 second half-life, so the word is still present while the creature
    // walks a few steps.
    const k = Math.pow(0.5, dt / 2.0);
    for (let i = 0; i < this.heard.length; i++) {
      this.heard[i] *= k;
      if (this.heard[i] < 0.01) this.heard[i] = 0;
    }
  }
}
