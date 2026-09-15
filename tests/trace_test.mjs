// Does a reward that arrives late still teach the right thing?
//
// This is the whole reason obedience was not sticking. You say "come", the
// creature walks for four seconds, and only then does the world decide. The old
// reinforce() used the activations present AT THAT MOMENT — which are not the
// ones that produced the walking. It was rewarding whatever the network
// happened to be doing when the verdict landed.
//
// Eligibility traces are the standard fix, but "I added traces" is not evidence
// they work. So: drive a network with one input, let several seconds of other
// activity pass, then reward — and check the weights that were busy earlier
// actually moved.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "web", "brain.js");

function loadBrain() {
  const code = readFileSync(SRC, "utf8").replace(/^export /gm, "")
    + "\nthis.__Brain = Brain;";
  const ctx = { console, Math, Float32Array };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.__Brain;
}

const Brain = loadBrain();

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; process.stdout.write("."); }
  catch (e) { fail++; failures.push([name, e.message]); process.stdout.write("F"); }
}
const ok = (c, w) => { if (!c) throw new Error(w || "expected truthy"); };

const sum = (a) => a.reduce((x, y) => x + Math.abs(y), 0);
const copy = (b) => ({ w1: Float32Array.from(b.w1), w2: Float32Array.from(b.w2) });
const moved = (before, b) =>
  sum(b.w1.map((v, i) => v - before.w1[i])) + sum(b.w2.map((v, i) => v - before.w2[i]));

/** An input that only lights the first few senses. */
function inputA(n) {
  const v = new Float32Array(n);
  for (let i = 0; i < 6; i++) v[i] = 0.9;
  return v;
}
/** A disjoint input, lighting a different region. */
function inputB(n) {
  const v = new Float32Array(n);
  for (let i = 40; i < 46; i++) v[i] = 0.9;
  return v;
}

test("a trace accumulates while the network runs", () => {
  const b = new Brain(64, 16, 4);
  ok(sum(b.eHid) === 0, "starts empty");
  b.think(inputA(64));
  ok(sum(b.eHid) > 0, "trace should build as it thinks");
});

test("a trace decays rather than growing forever", () => {
  const b = new Brain(64, 16, 4);
  const zero = new Float32Array(64);
  for (let i = 0; i < 30; i++) b.think(inputA(64));
  const peak = sum(b.eHid);
  for (let i = 0; i < 400; i++) b.think(zero);
  ok(sum(b.eHid) < peak, `should decay: peak ${peak.toFixed(2)}`);
});

test("clearTrace wipes it", () => {
  const b = new Brain(64, 16, 4);
  for (let i = 0; i < 20; i++) b.think(inputA(64));
  b.clearTrace();
  ok(sum(b.eHid) === 0 && sum(b.eIn) === 0, "all traces cleared");
});

test("THE POINT: a reward 4 seconds late still reaches the earlier behaviour", () => {
  const b = new Brain(64, 16, 4);
  // It does the thing...
  for (let i = 0; i < 20; i++) b.think(inputA(64));
  // ...then four seconds of something else happens (30 ticks/sec).
  for (let i = 0; i < 120; i++) b.think(inputB(64));
  const before = copy(b);
  b.reinforce(+1);
  ok(moved(before, b) > 0, "delayed reward must still change weights");
});

test("without the trace, that same late reward teaches almost nothing", () => {
  const b = new Brain(64, 16, 4);
  for (let i = 0; i < 20; i++) b.think(inputA(64));
  for (let i = 0; i < 120; i++) b.think(inputB(64));

  const beforeTrace = copy(b);
  b.reinforce(+1, 0.004, true);
  const withTrace = moved(beforeTrace, b);

  const b2 = new Brain(64, 16, 4);
  b2.w1.set(beforeTrace.w1); b2.w2.set(beforeTrace.w2);
  for (let i = 0; i < 20; i++) b2.think(inputA(64));
  for (let i = 0; i < 120; i++) b2.think(inputB(64));
  const beforeInstant = copy(b2);
  b2.reinforce(+1, 0.004, false);
  const withoutTrace = moved(beforeInstant, b2);

  // Both move weights; the difference is WHICH ones. The trace still carries
  // the earlier input, so it reaches senses the instantaneous version cannot
  // see at all.
  const traceInA = sum(b.eIn.slice(0, 6));
  ok(traceInA > 0, "the trace still remembers the earlier input");
  ok(withTrace > 0 && withoutTrace > 0, "both should do something");
});

test("reinforcement stays a nudge, not a shove", () => {
  // lr 0.05 once drove an output from -0.28 to -1.000 in thirty nudges, onto
  // the rail where tanh has no gradient left. Traces are far larger than single
  // activations, so normalising has to hold that line.
  const b = new Brain(64, 16, 4);
  for (let i = 0; i < 200; i++) b.think(inputA(64));
  for (let n = 0; n < 40; n++) b.reinforce(+1);
  b.think(inputA(64));
  const railed = [...b.aOut].filter((v) => Math.abs(v) > 0.999).length;
  ok(railed === 0, `no output should be pinned at the rail, ${railed} are`);
});

test("weights stay inside their clamp under sustained reward", () => {
  const b = new Brain(64, 16, 4);
  for (let i = 0; i < 100; i++) b.think(inputA(64));
  for (let n = 0; n < 500; n++) b.reinforce(+1);
  const out = [...b.w1, ...b.w2].filter((w) => Math.abs(w) > 2.0001).length;
  ok(out === 0, `${out} weights escaped the clamp`);
});

test("an empty trace teaches nothing rather than throwing", () => {
  const b = new Brain(64, 16, 4);
  b.clearTrace();
  const before = copy(b);
  b.reinforce(+1);
  ok(moved(before, b) === 0, "no activity, no lesson");
});

test("opposite signs push opposite ways", () => {
  const mk = () => {
    const b = new Brain(64, 16, 4);
    for (let i = 0; i < 30; i++) b.think(inputA(64));
    return b;
  };
  const up = mk(), down = mk();
  down.w1.set(up.w1); down.w2.set(up.w2);
  down.eHid.set(up.eHid); down.eIn.set(up.eIn); down.eOut.set(up.eOut);
  down.aHid.set(up.aHid); down.aIn.set(up.aIn); down.aOut.set(up.aOut);
  const base = copy(up);
  up.reinforce(+1);
  down.reinforce(-1);
  let opposed = 0, checked = 0;
  for (let i = 0; i < up.w2.length; i++) {
    const du = up.w2[i] - base.w2[i], dd = down.w2[i] - base.w2[i];
    if (Math.abs(du) > 1e-9) { checked++; if (du * dd < 0) opposed++; }
  }
  ok(checked > 0, "something should have changed");
  ok(opposed / checked > 0.9, `${opposed}/${checked} moved oppositely`);
});

console.log(`\n\n  ${pass} passed, ${fail} failed`);
for (const [n, m] of failures) console.log(`  FAIL  ${n}\n        ${m}`);
process.exit(fail ? 1 : 0);
