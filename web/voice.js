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
  constructor(onWord) {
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
    this.rec.onresult = (e) => {
      const said = e.results[e.results.length - 1][0].transcript.toLowerCase();
      this.parse(said);
    };
    // Chrome stops listening on its own after a pause; restart or the mic
    // silently dies after the first sentence and looks like a bug.
    this.rec.onend = () => { if (this.listening) try { this.rec.start(); } catch {} };
  }

  parse(said) {
    // Match on substrings so "don't eat that" and "no no no" both land. A
    // strict equality check fails on almost everything a person actually says.
    let hit = null;
    if (/don'?t|do not/.test(said)) hit = "dont";
    else if (/\bno\b|bad|stop that/.test(said)) hit = "no";
    else if (/good|yes|nice|well done/.test(said)) hit = "good";
    else hit = WORDS.find((w) => said.includes(w)) || null;
    if (!hit) return;
    this.heard[WORDS.indexOf(hit)] = 1;
    this.lastWord = { word: hit, said, at: performance.now() };
    this.onWord(hit, said);
  }

  toggle() {
    if (this.unsupported) return false;
    this.listening = !this.listening;
    try { this.listening ? this.rec.start() : this.rec.stop(); } catch {}
    return this.listening;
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
