// One way to talk to the mind server.
//
// There were three: converse() and narrate() in habitat.js and interpret() in
// voice.js, each with its own fetch, its own error handling and its own idea of
// what "busy" meant. That is why a spent quota surfaced as a shrug in one path
// and a blank reply in another — three places to get it right, and it was only
// ever right in one of them.
//
// Everything here is O(1) per call and bounded in memory:
//
//   cache        Map, insertion-ordered, evicted oldest-first at a hard cap.
//                get/set are O(1); memory is O(CACHE_MAX), not O(session).
//   coalescing   identical requests in flight share one promise, so holding a
//                key down or two creatures asking at once costs one round trip.
//   throttle     one timestamp per kind, O(1) check, no timers to leak.
//
// The point of all three is the same: the network is the slow, expensive,
// rate-limited part, so the cheapest request is the one never sent.

// Same origin, because one server now serves both the garden and the mind.
//
// This was "http://127.0.0.1:8421" — the port of a second, separate server,
// baked into the JavaScript. That works on one laptop and nowhere else: a
// deployed app is given exactly one port, at boot, and it is not that one. A
// relative URL is also what keeps the deployed version free of CORS entirely.
//
// Opening index.html straight off disk has a file: origin with no server behind
// it, so fall back to the dev port for that case rather than failing silently.
const BASE = (typeof location !== "undefined" && /^https?:$/.test(location.protocol))
  ? "" : "http://127.0.0.1:8420";

// Bounded so an overnight run cannot grow the cache without limit. 400 entries
// of short strings is tens of KB.
const CACHE_MAX = 400;

// Per-kind minimum gap. Conversation is user-driven and should feel immediate;
// narration is on a timer and can be lazy.
// 2500 was a machine's idea of conversation: the second line landed before the
// first had been read, and they re-described an unchanged scene every few
// seconds. An exchange between two creatures is not a stream — it should land,
// be read, and leave a silence.
// plan is gated twice: by this floor, and by a situation signature in
// planner.js that refuses to re-decide an unchanged world. The floor alone
// would burn money re-deciding the same thing every 9 seconds forever.
const THROTTLE = { interpret: 0, converse: 0, dialogue: 14000, narrate: 8000,
                   plan: 9000, talk: 6500 };

// Which kinds are worth caching. Interpretation is a pure function of the
// phrase — people repeat themselves constantly and paying twice is silly.
// Replies depend on live state and must never be cached.
const CACHEABLE = new Set(["interpret"]);

const PATH = {
  interpret: "/interpret",
  converse: "/converse",
  dialogue: "/dialogue",
  narrate: "/",
  plan: "/plan",
  talk: "/talk",
};

const cache = new Map();          // key -> resolved value
const inflight = new Map();       // key -> Promise
const lastAt = new Map();         // kind -> timestamp

// ── nobody is watching, so stop paying ─────────────────────────────────────
//
// A saturated garden makes roughly 1600 upstream calls an hour. A background tab
// is already safe by accident — browsers stop requestAnimationFrame, so the loop
// that would make those calls does not run — but a tab that is VISIBLE and
// unattended is not. Left on a second monitor overnight, this quietly spends all
// night on a conversation nobody will ever read.
//
// So the two expensive, self-driving kinds are gated on recent human presence.
// Anything the person actually initiated is never gated: `interpret` and
// `converse` exist because somebody just typed something, and refusing those
// would break the feature to save a fraction of the cost.
//
// Presence is any real input, not focus. A tab can hold focus untouched for
// hours, and a person reading the event log without touching anything is still
// watching — which is why the timeout is generous rather than tight.
const IDLE_MS = 5 * 60 * 1000;
const SELF_DRIVEN = new Set(["plan", "talk", "dialogue", "narrate"]);
let lastSeen = Date.now();
export const presence = { idle: false, hidden: false };

if (typeof document !== "undefined" && document.addEventListener) {
  const awake = () => { lastSeen = Date.now(); };
  for (const ev of ["keydown", "mousemove", "mousedown", "wheel", "touchstart"]) {
    document.addEventListener(ev, awake, { passive: true });
  }
  // Coming back to the tab counts as arriving, so the garden resumes at once
  // rather than after the next mouse twitch.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) awake();
  });
}

/**
 * Someone is here without touching anything. Speaking into the mic fires none
 * of the input events above, so a person talking hands-free was marked idle
 * after five minutes — and then the plan that answers them was skipped as
 * unattended, while they stood there talking to it.
 */
export function noteHuman() { lastSeen = Date.now(); }

/** True when this call should be skipped because nobody is there for it. */
function unattended(kind) {
  if (!SELF_DRIVEN.has(kind)) return false;
  if (typeof document === "undefined") return false;
  presence.hidden = !!document.hidden;
  presence.idle = Date.now() - lastSeen > IDLE_MS;
  return presence.hidden || presence.idle;
}

/** How the UI explains a garden that has gone quiet on purpose. */
export function presenceLine() {
  if (presence.hidden) return "paused — this tab is in the background";
  if (presence.idle) return "paused after 5 minutes idle — move the mouse to resume";
  return "";
}

/** Connection state, so the UI can say which kind of silence this is. */
export const mindState = {
  ok: true,
  quota: false,       // allowance spent — retrying will not help
  busy: false,        // throttled upstream — retrying will
  offline: false,     // server not running
  lastError: "",
};

function remember(key, value) {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) {
    // Map preserves insertion order, so the first key is the oldest.
    cache.delete(cache.keys().next().value);
  }
}

function noteResult(d) {
  mindState.quota = !!d?.quota;
  mindState.busy = !!d?.busy;
  mindState.offline = false;
  mindState.ok = !d?.quota && !d?.busy && !d?.error;
  mindState.lastError = d?.error || "";
}

/**
 * Ask the mind server one thing.
 *
 * @param {string} kind     interpret | converse | dialogue | narrate
 * @param {object} payload  sent as JSON
 * @param {string} [cacheKey] stable identity for dedupe; defaults to the body
 * @param {string} [lane] independent throttle bucket — two creatures planning
 *   should not share one timer, or each gets half the rate.
 * @returns {Promise<object|null>} null when throttled or unreachable
 */
export async function ask(kind, payload, cacheKey, lane = "") {
  const path = PATH[kind];
  if (!path) throw new Error(`unknown mind request: ${kind}`);

  const key = `${kind}:${cacheKey ?? JSON.stringify(payload)}`;

  // Checked before the cache, because a cache hit on a self-driven kind would
  // still let the simulation carry on thinking it was being answered.
  if (unattended(kind)) return null;

  if (CACHEABLE.has(kind) && cache.has(key)) return cache.get(key);
  // Two callers asking the same thing at once wait on one request rather than
  // racing. This is what stops holding a key down from fanning out.
  if (inflight.has(key)) return inflight.get(key);

  const gap = THROTTLE[kind] ?? 0;
  if (gap) {
    const bucket = lane ? `${kind}:${lane}` : kind;
    const now = performance.now();
    if (now - (lastAt.get(bucket) ?? -Infinity) < gap) return null;
    lastAt.set(bucket, now);
  }

  const p = (async () => {
    try {
      const r = await fetch(BASE + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      noteResult(d);
      if (CACHEABLE.has(kind) && !d.quota && !d.busy && !d.error) remember(key, d);
      return d;
    } catch (e) {
      mindState.ok = false;
      mindState.offline = true;
      mindState.lastError = String(e?.message || e).slice(0, 80);
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, p);
  return p;
}

/** One line explaining the current silence, or "" when things are fine. */
export function mindStatusLine() {
  // A deliberate pause is not a failure and must be said first, or an idle
  // garden reports itself as broken.
  const p = presenceLine();
  if (p) return p;
  // The advice has to match where this is running. "start the server" is
  // useless to a visitor on a deployed URL who cannot start anything, and it
  // reads as the page blaming them for it.
  if (mindState.offline) {
    return BASE === "" && !/^(localhost|127\.)/.test(location.hostname)
      ? "the server is not answering — it may be waking up, try again in a moment"
      : "mind server not running — python3 server/mind.py";
  }
  if (mindState.quota) return "the AI's quota is used up — add credits to keep talking";
  if (mindState.busy) return "the translator is busy — try again in a moment";
  if (mindState.lastError) return mindState.lastError;
  return "";
}

export const __stats = () => ({ cached: cache.size, inflight: inflight.size });
