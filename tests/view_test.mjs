// Does the creature's view read back as what it is actually looking at?
//
// This exists because viewSummary() read plane 0 — the RED-GREEN opponency
// channel — added 0.5 and treated it as brightness. Grass is (92,138,72), so
// r-g = -0.18, which became 0.32 and fell below the "dark" threshold. Any frame
// with grass in it reported "mostly dark, nothing clear".
//
// Nothing caught it. The module loaded, the pixels were correct, the network
// trained fine. The only symptom was a creature standing in a sunlit garden
// insisting it was in the dark and never mentioning the fruit at its feet —
// which read as the LLM being dim rather than the readout being wrong.
//
// So: build buffers out of the scene's real material colours, push them through
// the same classifier the game uses, and assert it names what is there.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "web", "habitat.js");

const BW = 24, BH = 18;

// Straight out of habitat.js material definitions.
const COLOR = {
  grass:       [0x5c, 0x8a, 0x48],
  grass2:      [0x6f, 0x9c, 0x50],
  redFruit:    [0xd6, 0x48, 0x3c],
  goldenFruit: [0xf0, 0xc0, 0x40],
  water:       [0x2f, 0x7f, 0xa8],
  foliage:     [0x47, 0x7a, 0x3c],
  trunk:       [0x6b, 0x4a, 0x30],
  skyTop:      [0x6f, 0xa8, 0xcc],
  rock:        [0x7c, 0x75, 0x68],
};

const rg = ([r, g]) => r / 255 - g / 255;
const by = ([r, g, b]) => b / 255 - (r / 255 + g / 255) * 0.5;

/** Pull the pure functions out of habitat.js without running the game. */
function loadViewCode() {
  const src = readFileSync(SRC, "utf8");
  const from = src.indexOf("function median(arr) {");
  const to = src.indexOf("async function narrate(");
  if (from < 0 || to < 0) throw new Error("view block not found — did the shape change?");
  const code = src.slice(from, to);
  const ctx = { BW, BH, brainInput: new Float32Array(BW * BH * 2), console };
  vm.createContext(ctx);
  vm.runInContext(code + "\nthis.__viewSummary = viewSummary;", ctx);
  return ctx;
}

const ctx = loadViewCode();

// The buffer holds LIT and FOGGED pixels, never raw swatches. The first version
// of this file tested the palette and passed while the creature still reported
// darkness, because fixed thresholds cannot survive an illuminant. Every scene
// below is therefore rendered through the same lighting the garden uses.
const SUN = [255, 220, 168];          // 0xffdca8 directional
const FOG = [216, 205, 180];          // 0xd8cdb4
const AMBIENT = 0.34;                 // hemisphere fill

/** Approximate what the renderer writes: light the colour, then fog by depth. */
function lit(c, depth = 0) {
  const out = [0, 1, 2].map((i) => {
    const light = (SUN[i] / 255) * (1 - AMBIENT) + AMBIENT;
    const v = (c[i] / 255) * light;
    const f = Math.min(1, Math.max(0, depth));          // 0 = near, 1 = far
    return 255 * (v * (1 - f) + (FOG[i] / 255) * f);
  });
  return out;
}

/** Paint the whole frame one colour, then optionally stamp a patch. */
function frame(bg, patch) {
  const plane = BW * BH;
  const buf = ctx.brainInput;
  for (let i = 0; i < plane; i++) { buf[i] = rg(bg); buf[plane + i] = by(bg); }
  if (patch) {
    const { color, x0, y0, w, h } = patch;
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const i = y * BW + x;
        buf[i] = rg(color); buf[plane + i] = by(color);
      }
  }
  return ctx.__viewSummary();
}

let pass = 0, fail = 0;
const failures = [];
function check(name, got, predicate, want) {
  const okay = predicate(got);
  if (okay) { pass++; process.stdout.write("."); }
  else { fail++; failures.push([name, want, got]); process.stdout.write("F"); }
}
const has = (sub) => (s) => s.toLowerCase().includes(sub);
const hasnt = (sub) => (s) => !s.toLowerCase().includes(sub);

/* ── the original bug ──────────────────────────────────────────────── */
check("a field of grass is NOT reported as darkness",
  frame(COLOR.grass), hasnt("dark"), "no mention of dark");

check("a field of grass is named as grass",
  frame(COLOR.grass), has("grass"), "mentions grass");

check("the second grass shade also reads as grass",
  frame(COLOR.grass2), has("grass"), "mentions grass");

/* ── the thing it kept failing to mention ──────────────────────────── */
check("red fruit in view is named",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 10, y0: 8, w: 5, h: 5 }),
  has("red fruit"), "mentions red fruit");

check("a big patch of fruit reads as close",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 8, y0: 6, w: 8, h: 7 }),
  has("close"), "says close");

check("a small patch of fruit reads as far off",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 11, y0: 8, w: 2, h: 2 }),
  has("far off"), "says far off");

/* ── bearings ──────────────────────────────────────────────────────── */
check("fruit on the left is reported to the left",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 1, y0: 8, w: 5, h: 5 }),
  has("to the left"), "to the left");

check("fruit on the right is reported to the right",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 18, y0: 8, w: 5, h: 5 }),
  has("to the right"), "to the right");

check("fruit dead centre is reported straight ahead",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 10, y0: 8, w: 4, h: 4 }),
  has("straight ahead"), "straight ahead");

/* ── the other things that matter ──────────────────────────────────── */
check("water is named",
  frame(COLOR.grass, { color: COLOR.water, x0: 4, y0: 11, w: 9, h: 6 }),
  has("water"), "mentions water");

check("the Tree's golden fruit is named as the Tree",
  frame(COLOR.foliage, { color: COLOR.goldenFruit, x0: 9, y0: 6, w: 6, h: 6 }),
  has("tree"), "mentions the Tree");

check("golden fruit is not confused with ordinary red fruit",
  frame(COLOR.foliage, { color: COLOR.goldenFruit, x0: 9, y0: 6, w: 6, h: 6 }),
  hasnt("red fruit"), "no red fruit");

check("red fruit is not confused with the Tree",
  frame(COLOR.grass, { color: COLOR.redFruit, x0: 9, y0: 6, w: 6, h: 6 }),
  hasnt("golden"), "no golden");

check("sky overhead is recognised as sky, not water",
  frame(COLOR.grass, { color: COLOR.skyTop, x0: 0, y0: 0, w: BW, h: 5 }),
  has("sky"), "mentions sky");

/* ── two things at once, which is the normal case ──────────────────── */
{
  const plane = BW * BH, buf = ctx.brainInput;
  for (let i = 0; i < plane; i++) { buf[i] = rg(COLOR.grass); buf[plane + i] = by(COLOR.grass); }
  const stamp = (c, x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = y * BW + x; buf[i] = rg(c); buf[plane + i] = by(c);
    }
  };
  stamp(COLOR.redFruit, 2, 9, 5, 5);
  stamp(COLOR.water, 16, 12, 7, 5);
  const out = ctx.__viewSummary();
  check("fruit and water are both reported", out,
    (s) => s.includes("red fruit") && s.includes("water"), "both named");
  check("each keeps its own bearing", out,
    (s) => /red fruit[^,]*to the left/.test(s) && /water[^,]*to the right/.test(s),
    "fruit left, water right");
}

/* ── the honest negative ───────────────────────────────────────────── */
check("a genuinely empty frame still says so",
  (() => { ctx.brainInput.fill(0); return ctx.__viewSummary(); })(),
  (s) => s.includes("eyes closed") || s.includes("nothing"), "reports nothing seen");

/* ── under real lighting, which is what actually broke ─────────────── */
check("LIT grass is still grass, not darkness",
  frame(lit(COLOR.grass)), hasnt("dark"), "no darkness");

check("LIT grass is named",
  frame(lit(COLOR.grass)), has("grass"), "mentions grass");

check("FOGGED distant grass is still grass, not darkness",
  frame(lit(COLOR.grass, 0.75)), hasnt("dark"), "no darkness at distance");

check("LIT red fruit on LIT grass is still named",
  frame(lit(COLOR.grass), { color: lit(COLOR.redFruit), x0: 10, y0: 8, w: 5, h: 5 }),
  has("red fruit"), "mentions red fruit");

check("fruit stays visible against HAZY grass",
  frame(lit(COLOR.grass, 0.6), { color: lit(COLOR.redFruit, 0.2), x0: 10, y0: 8, w: 5, h: 5 }),
  has("red fruit"), "mentions red fruit through haze");

check("LIT water is still water",
  frame(lit(COLOR.grass), { color: lit(COLOR.water), x0: 4, y0: 11, w: 9, h: 6 }),
  has("water"), "mentions water");

check("a dim evening frame is not called dark either",
  frame(lit(COLOR.grass).map((v) => v * 0.55),
        { color: lit(COLOR.redFruit).map((v) => v * 0.55), x0: 10, y0: 8, w: 5, h: 5 }),
  (s) => !s.includes("dark") && s.includes("red fruit"), "fruit visible when dim");

/* ── weather, read from the pixels ─────────────────────────────────── */
// The storm dims the sun and pulls grey fog in. These build frames the way the
// renderer would under those conditions and assert the classifier notices it —
// without ever being told a storm exists.
const STORM_FOG = [142, 154, 164];          // 0x8e9aa4

function stormy(c, depth) {
  const light = 0.75 / 2.4;                 // sun drops from 2.4 to 0.75
  return [0, 1, 2].map((i) => {
    const v = (c[i] / 255) * (light * 0.66 + 0.34);
    const f = Math.min(1, Math.max(0, depth));
    return 255 * (v * (1 - f) + (STORM_FOG[i] / 255) * f);
  });
}

check("a sunlit frame is NOT reported as rain",
  frame(lit(COLOR.grass)), hasnt("rain"), "no rain when clear");

check("a hazy but sunlit frame is still not rain",
  frame(lit(COLOR.grass, 0.6)), hasnt("rain"), "warm fog alone is not a storm");

check("a storm IS reported as rain",
  frame(stormy(COLOR.grass, 0.55)), has("rain"), "mentions rain");

check("a storm is not mistaken for darkness",
  frame(stormy(COLOR.grass, 0.55)), hasnt("nothing it can make out"), "not blank");

check("fruit is still findable in the rain",
  frame(stormy(COLOR.grass, 0.5), { color: stormy(COLOR.redFruit, 0.15), x0: 10, y0: 8, w: 5, h: 5 }),
  has("red fruit"), "food still visible through a storm");

console.log(`\n\n  ${pass} passed, ${fail} failed`);
for (const [n, want, got] of failures) console.log(`  FAIL  ${n}\n        wanted ${want}\n        got    "${got}"`);
process.exit(fail ? 1 : 0);
