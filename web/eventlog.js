// A running record of what actually happened.
//
// Until now everything was a snapshot: the panels showed the CURRENT goal, the
// CURRENT thought, the CURRENT counts. That makes it impossible to answer the
// only questions worth asking — did the plan change because the situation
// changed? did it obey? did they ever push a stone together? is the vocabulary
// drifting or settling? A snapshot cannot show a trend, and this project is
// entirely about trends.
//
// Bounded on purpose: a ring of the last N entries, so an overnight run costs
// the same memory as a one-minute one. The DOM is only touched when something
// is actually added, because rewriting a 200-line panel every frame is how you
// lose the frame budget to text layout.

const MAX = 240;

const KIND = {
  plan:    { tag: "PLAN",   color: "#c47fb4" },
  voice:   { tag: "VOICE",  color: "#c4a97f" },
  obey:    { tag: "OBEY",   color: "#7fc4a9" },
  signal:  { tag: "SIGNAL", color: "#7f9dc4" },
  world:   { tag: "WORLD",  color: "#8fa896" },
  concept: { tag: "WORD",   color: "#b4c47f" },
  error:   { tag: "ERROR",  color: "#c4807f" },
};

const entries = [];
let dirty = false;
let started = performance.now();

/** Seconds since the page loaded, so entries can be related to each other. */
function stamp() {
  const t = (performance.now() - started) / 1000;
  const m = Math.floor(t / 60), sec = (t % 60).toFixed(1).padStart(4, "0");
  return `${String(m).padStart(2, "0")}:${sec}`;
}

export function logEvent(kind, text, detail = "") {
  const k = KIND[kind] || KIND.world;
  entries.push({ at: stamp(), tag: k.tag, color: k.color, text, detail });
  if (entries.length > MAX) entries.shift();
  dirty = true;
  // Also to the console, so a long run can be scrolled back through, copied,
  // or grepped — which the on-screen panel is the wrong tool for.
  console.log(`%c[${k.tag}]%c ${text}${detail ? "  — " + detail : ""}`,
              `color:${k.color};font-weight:600`, "color:inherit");
}

/** Only rebuilds when something changed. Call it as often as you like. */
export function renderLog(el) {
  if (!el || !dirty) return;
  dirty = false;
  // Newest first: the interesting line is the one that just happened, and
  // scrolling down to find it every time gets old immediately.
  el.innerHTML = entries.slice(-80).reverse().map((e) =>
    `<div style="margin-bottom:3px">`
    + `<span style="color:#4f6152">${e.at}</span> `
    + `<span style="color:${e.color};font-weight:600">${e.tag}</span> `
    + `<span style="color:#b9c9bd">${escapeHtml(e.text)}</span>`
    + (e.detail ? `<span style="color:#5f7266"> — ${escapeHtml(e.detail)}</span>` : "")
    + `</div>`).join("");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/** Everything, as text — for pasting somewhere that is not a browser. */
export function logAsText() {
  return entries.map((e) =>
    `${e.at}  ${e.tag.padEnd(6)} ${e.text}${e.detail ? "  — " + e.detail : ""}`
  ).join("\n");
}

export function clearLog() {
  entries.length = 0;
  started = performance.now();
  dirty = true;
}

export const __count = () => entries.length;
