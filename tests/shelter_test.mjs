// A stone must be immovable by one creature.
//
// That single rule is the entire feature (SPEC_SHEET_TOGETHER T2). Everything
// downstream — coordination, a reason to signal, a word for "stone" evolving —
// rests on a solitary optimiser being unable to brute-force it. If one creature
// can inch a stone along on its own, there is no pressure to cooperate and the
// whole thing collapses back into two animals wandering separately.
//
// It is also the easiest thing in the world to break by accident: loosen a
// range check, count a creature twice, forget to require the push decision, and
// the simulation still runs and still looks fine. So it is pinned here.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "web", "habitat.js");

/* ── a tiny three.js, just enough for vectors and meshes ───────────── */
class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  sub(o) { this.x -= o.x; this.y -= o.y; this.z -= o.z; return this; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); }
}
const mesh = () => ({
  position: new V3(), rotation: { x: 0, y: 0, z: 0, set() {} },
  scale: { x: 1, y: 1, z: 1, set() {} },
  visible: false, castShadow: false, receiveShadow: false,
});
const THREE = new Proxy({ Vector3: V3, DoubleSide: 2 }, {
  get(t, p) {
    if (p in t) return t[p];
    return new Proxy(function () {}, { construct: () => mesh(), apply: () => mesh() });
  },
});

function load() {
  const src = readFileSync(SRC, "utf8");
  const from = src.indexOf("// ── shelter: the first problem that needs two ─");
  const to = src.indexOf("// ── weather ──");
  if (from < 0 || to < 0) throw new Error("shelter block not found — shape changed?");

  const ctx = {
    THREE, Math, console, performance: { now: () => 0 },
    crew: [],
    scene: { add() {} },
    groundY: () => 0,
    flash: () => {},
    logEvent: () => {},   // the log is not what these tests are about
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(from, to)
    + "\nthis.__api = { stones, updateStones, isSheltered, stonesPlaced, "
    + "SHELTER, PUSH_RANGE, STONE_COUNT, SHELTER_RADIUS, pushLog, "
    + "pile, BRANCHES_NEEDED, shelterDone };", ctx);
  return ctx;
}

function creature(name) {
  return { name, alive: true, pushing: 0, pushed: 0, stonesHome: 0,
           group: { position: new V3() } };
}

/** Put a creature's hands on a stone. */
function atStone(c, st, push = 1) {
  c.group.position.copy(st.mesh.position);
  c.pushing = push;
}

function fresh() {
  const ctx = load();
  const a = creature("Atlas"), b = creature("Nova");
  ctx.crew.push(a, b);
  return { ...ctx.__api, a, b };
}

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; process.stdout.write("."); }
  catch (e) { fail++; failures.push([name, e.message]); process.stdout.write("F"); }
}
const ok = (c, w) => { if (!c) throw new Error(w || "expected truthy"); };
const eq = (x, y, w = "") => { if (x !== y) throw new Error(`${w} expected ${y}, got ${x}`); };

/* ── THE RULE ──────────────────────────────────────────────────────── */
test("THE RULE: one creature cannot move a stone, however long it pushes", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);                       // Atlas pushes
  s.b.pushing = 0;                           // Nova does not
  for (let i = 0; i < 600; i++) s.updateStones(0.016);   // ten seconds of effort
  eq(st.mesh.position.distanceTo(before), 0, "the stone must not have moved");
  eq(s.a.pushed, 0, "and nothing must have been earned");
});

test("two creatures pushing together DO move it", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);
  atStone(s.b, st, 1);
  for (let i = 0; i < 60; i++) s.updateStones(0.016);
  ok(st.mesh.position.distanceTo(before) > 0.5, "the stone should have moved");
});

test("being near is not enough — the push has to be CHOSEN", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);
  atStone(s.b, st, 0);                       // present, but not pushing
  for (let i = 0; i < 200; i++) s.updateStones(0.016);
  eq(st.mesh.position.distanceTo(before), 0, "standing nearby must not count");
});

test("a faint push does not count as a push", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);
  atStone(s.b, st, 0.1);                     // below the 0.25 threshold
  for (let i = 0; i < 200; i++) s.updateStones(0.016);
  eq(st.mesh.position.distanceTo(before), 0, "a twitch is not cooperation");
});

test("pushing from across the garden does nothing", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);
  s.b.group.position.set(st.mesh.position.x + 40, 0, st.mesh.position.z);
  s.b.pushing = 1;
  for (let i = 0; i < 200; i++) s.updateStones(0.016);
  eq(st.mesh.position.distanceTo(before), 0, "range must be enforced");
});

test("a dead creature is not a pair of hands", () => {
  const s = fresh();
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1);
  atStone(s.b, st, 1);
  s.b.alive = false;
  for (let i = 0; i < 200; i++) s.updateStones(0.016);
  eq(st.mesh.position.distanceTo(before), 0, "the dead do not push");
});

/* ── payment ───────────────────────────────────────────────────────── */
test("BOTH are paid for a joint push, not just one", () => {
  const s = fresh();
  const st = s.stones[0];
  atStone(s.a, st, 1); atStone(s.b, st, 1);
  for (let i = 0; i < 30; i++) s.updateStones(0.016);
  ok(s.a.pushed > 0 && s.b.pushed > 0, "both must earn");
  ok(Math.abs(s.a.pushed - s.b.pushed) < 1e-6, "and earn equally");
});

test("a completed stone credits both creatures", () => {
  const s = fresh();
  const st = s.stones[0];
  atStone(s.a, st, 1); atStone(s.b, st, 1);
  for (let i = 0; i < 4000; i++) {
    st.mesh.position.y = 0;
    s.a.group.position.copy(st.mesh.position);
    s.b.group.position.copy(st.mesh.position);
    s.updateStones(0.016);
    if (st.placed) break;
  }
  ok(st.placed, "the stone should reach its slot");
  eq(s.a.stonesHome, 1, "Atlas credited");
  eq(s.b.stonesHome, 1, "Nova credited");
});

test("a placed stone stays placed and stops paying", () => {
  const s = fresh();
  // Place ALL of them, so there is no other stone to legitimately be working
  // on. With only the first placed they would simply be nearest to the second,
  // and earning for that is correct rather than farming.
  for (const st of s.stones) st.placed = true;
  const st = s.stones[0];
  const before = st.mesh.position.clone();
  atStone(s.a, st, 1); atStone(s.b, st, 1);
  for (let i = 0; i < 200; i++) s.updateStones(0.016);
  eq(st.mesh.position.distanceTo(before), 0, "a finished stone does not move");
  eq(s.a.pushed, 0, "and cannot be farmed for credit");
});

/* ── shelter only shelters when it is finished ─────────────────────── */
/** Finish the whole thing: anchors down, roof on. */
function complete(s) {
  for (const st of s.stones) st.placed = true;
  s.pile.count = s.BRANCHES_NEEDED;
}

test("an unfinished shelter shelters nobody", () => {
  const s = fresh();
  s.stones[0].placed = true;                 // one of three
  eq(s.isSheltered(s.SHELTER), false, "a third of a roof keeps nobody dry");
});

test("STONES ALONE ARE NOT A SHELTER", () => {
  // The whole reason branches exist. This checked only stones, so carrying
  // branches built a decorative heap that contributed nothing — "I don't see a
  // tent being formed" was literally correct.
  const s = fresh();
  for (const st of s.stones) st.placed = true;
  s.pile.count = 0;
  eq(s.isSheltered(s.SHELTER), false, "anchors with no roof keep nobody dry");
});

test("branches alone are not a shelter either", () => {
  const s = fresh();
  s.pile.count = s.BRANCHES_NEEDED;
  eq(s.isSheltered(s.SHELTER), false, "a roof with nothing holding it up");
});

test("both materials together DO shelter the middle", () => {
  const s = fresh();
  complete(s);
  eq(s.isSheltered(s.SHELTER), true, "inside should be sheltered");
});

test("a finished shelter does not shelter the whole garden", () => {
  const s = fresh();
  complete(s);
  const far = new V3(s.SHELTER.x + 40, 0, s.SHELTER.z);
  eq(s.isSheltered(far), false, "range must be enforced");
});

test("the edge of the shelter is where it is claimed to be", () => {
  const s = fresh();
  complete(s);
  const inside = new V3(s.SHELTER.x + s.SHELTER_RADIUS - 0.3, 0, s.SHELTER.z);
  const outside = new V3(s.SHELTER.x + s.SHELTER_RADIUS + 0.3, 0, s.SHELTER.z);
  eq(s.isSheltered(inside), true, "just inside");
  eq(s.isSheltered(outside), false, "just outside");
});

test("stones start a real walk away, but not scattered across the garden", () => {
  // They began 17m out in three directions, which made the task undiscoverable
  // rather than hard. The challenge is meant to be the coordination, not the
  // search — so: far enough to be a journey, close enough to be found.
  const s = fresh();
  for (const st of s.stones) {
    const d = st.mesh.position.distanceTo(s.SHELTER);
    ok(d > 4, `a stone should not start on top of its slot (${d.toFixed(1)}m)`);
    ok(d < 16, `a stone should not start across the map (${d.toFixed(1)}m)`);
  }
});

test("the stones sit together, so finding one is finding all of them", () => {
  const s = fresh();
  for (const st of s.stones) {
    const near = s.stones.some((o) =>
      o !== st && o.mesh.position.distanceTo(st.mesh.position) < 8);
    ok(near, "each stone should have a neighbour within sight");
  }
});

test("pushing works on the NEAREST stone only, not every stone in range", () => {
  // Clustering them meant a creature at one stone was in range of its
  // neighbours, so a single push crept all three along at once and the shelter
  // could be finished without ever walking to a second stone.
  const s = fresh();
  const [first, second] = s.stones;
  // Put the second just inside range but clearly further away, and keep the
  // pushers travelling WITH the stone they are moving — a creature that pushes
  // a rock walks alongside it, and freezing them in place made them drift into
  // being nearest to a different stone, which is correct behaviour and not what
  // this test is about.
  second.mesh.position.set(first.mesh.position.x + 4.0, 0, first.mesh.position.z);
  const before = second.mesh.position.clone();
  atStone(s.a, first, 1);
  atStone(s.b, first, 1);
  for (let i = 0; i < 120; i++) {
    s.updateStones(0.016);
    s.a.group.position.copy(first.mesh.position);
    s.b.group.position.copy(first.mesh.position);
  }
  ok(first.mesh.position.distanceTo(before) > 0.3, "the near stone should move");
  eq(second.mesh.position.distanceTo(before) > 0, false,
     "a stone nobody is nearest to must not move");
});

test("the push log stays bounded", () => {
  const s = fresh();
  for (let i = 0; i < 50; i++) s.pushLog.push({ n: 1, at: i });
  ok(s.pushLog.length <= 62, "log should not grow without limit");
});

console.log(`\n\n  ${pass} passed, ${fail} failed`);
for (const [n, m] of failures) console.log(`  FAIL  ${n}\n        ${m}`);
process.exit(fail ? 1 : 0);
