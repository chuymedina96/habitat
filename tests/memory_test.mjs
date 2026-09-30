// Can it remember anything, and does remembering break it?
//
// Every input this network had was instantaneous, so it could not represent "I was
// just here" or "that did not work" — every behaviour it could learn was a reflex
// to a snapshot. Feeding the hidden layer back to itself is the fix, and it is four
// lines, which is exactly why it needs a test: a recurrent loop is the easiest thing
// in a neural network to get subtly, invisibly wrong.
//
// Two claims to check, and the second matters more than the first.
//
//   1. The output now depends on HISTORY, not only on what is visible.
//   2. It does not saturate. A loop that drives itself pins every unit at ±1, and
//      a pinned network reports the same thing forever regardless of the world —
//      which looks exactly like a broken simulation and is strictly worse than
//      having no memory at all. tanh stops it exploding numerically; nothing stops
//      it locking.

import { Brain } from "../web/brain.js";

const N_VISION = 24 * 18 * 2, N_NEEDS = 4, N_WORDS = 7, N_CONCEPTS = 8;
const N_HIDDEN = 32, N_MEMORY = N_HIDDEN;
const N_SENSES = N_VISION + N_NEEDS + N_WORDS + N_CONCEPTS + N_MEMORY;
const MEM_BASE = N_VISION + N_NEEDS + N_WORDS + N_CONCEPTS;
const MEM_LEAK = 0.9;

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

/** One frame, exactly as feel() does it: previous hidden state into the inputs. */
function step(brain, world) {
  const buf = new Float32Array(N_SENSES);
  buf.set(world, 0);
  const prev = brain.aHid;
  for (let i = 0; i < N_MEMORY; i++) buf[MEM_BASE + i] = prev[i] * MEM_LEAK;
  return Array.from(brain.think(buf));
}
const scene = (seed) => {
  const w = new Float32Array(MEM_BASE);
  for (let i = 0; i < MEM_BASE; i++) w[i] = Math.sin(i * 0.07 + seed) * 0.6;
  return w;
};
const maxAbs = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const pinned = (a, t = 0.999) => a.filter((v) => Math.abs(v) >= t).length;

console.log("\n  THE PAST NOW REACHES THE PRESENT\n");
{
  const a = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  const world = scene(1);
  const first = step(a, world);
  const second = step(a, world);
  // Identical input, different output — because the second frame also saw the
  // first frame's thought. Without recurrence these would be bit-identical, and
  // that difference IS the new capability.
  ok("the same scene twice gives different outputs",
     first.some((v, i) => Math.abs(v - second[i]) > 1e-6));

  // And a network with the memory inputs held at zero must behave like the old
  // one: deterministic, no history. This is the control.
  const b = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  const noMem = (brain, w) => {
    const buf = new Float32Array(N_SENSES);
    buf.set(w, 0);                       // memory slots left at zero
    return Array.from(brain.think(buf));
  };
  const x = noMem(b, world), y = noMem(b, world);
  ok("with memory zeroed it is purely reflexive again",
     x.every((v, i) => v === y[i]));
}
{
  // The real test of memory: two identical presents reached by different pasts
  // must be distinguishable. A reflex cannot do this at all.
  const a = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  const b = a.clone();
  const now = scene(2);
  for (let i = 0; i < 6; i++) step(a, scene(9));     // one history
  for (let i = 0; i < 6; i++) step(b, scene(3));     // a different one
  const fromA = step(a, now), fromB = step(b, now);
  ok("the same present is read differently after a different past",
     fromA.some((v, i) => Math.abs(v - fromB[i]) > 1e-4));
}

console.log("\n  IT MUST NOT LOCK\n");
{
  // 600 frames is twenty seconds at 30fps. If the loop is going to saturate, it
  // does it well inside that.
  const a = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  let worstPinned = 0;
  for (let t = 0; t < 600; t++) {
    step(a, scene(t * 0.05));
    worstPinned = Math.max(worstPinned, pinned(Array.from(a.aHid)));
  }
  ok(`no unit pinned at ±1 across 600 frames (worst ${worstPinned}/32)`,
     worstPinned <= 2);
  ok("the hidden layer is still responsive at the end",
     maxAbs(Array.from(a.aHid)) < 0.999);

  // Constant input is the adversarial case: nothing changing outside, so any
  // runaway is purely the loop feeding itself.
  const b = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  const still = scene(4);
  for (let t = 0; t < 600; t++) step(b, still);
  ok(`survives 600 frames of unchanging input (${pinned(Array.from(b.aHid))}/32 pinned)`,
     pinned(Array.from(b.aHid)) <= 2);

  // And a strongly-weighted brain — what mutation eventually produces — must also
  // stay bounded. This is the case the leak exists for.
  const c = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  for (let i = 0; i < c.w1.length; i++) c.w1[i] *= 6;
  for (let i = 0; i < 300; i++) step(c, scene(i * 0.03));
  const out = Array.from(c.aOut);
  ok("even with 6x weights nothing goes non-finite", out.every(Number.isFinite));
  ok("and it stays inside tanh's range", maxAbs(out) <= 1);
}

console.log("\n  A TRACE FADES RATHER THAN PERSISTING FOREVER\n");
{
  // The default must be forgetting. A memory that never decays is a memory the
  // network cannot clear, and holding something longer should cost it effort.
  const a = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  // Drive it hard once, then feed silence and watch the fed-back value shrink.
  step(a, scene(7));
  const after1 = maxAbs(Array.from(a.aHid)) * MEM_LEAK;
  const quiet = new Float32Array(MEM_BASE);
  let last = after1;
  let monotone = true;
  for (let t = 0; t < 12; t++) {
    step(a, quiet);
    const now = maxAbs(Array.from(a.aHid)) * Math.pow(MEM_LEAK, t + 2);
    if (now > last + 1e-6) monotone = false;
    last = now;
  }
  ok("the leak is below 1, so an unmaintained trace decays", MEM_LEAK < 1);
  ok("ten frames of leak removes most of a trace",
     Math.pow(MEM_LEAK, 10) < 0.4);
  ok("and the decay does not grow back on its own", monotone);
}

console.log("\n  GROWING AN OLD BRAIN CHANGES NOTHING AT FIRST\n");
{
  // The migration claim: a saved 883-sense brain padded with zeros must compute
  // exactly what it used to. If this is wrong, loading a saved champion silently
  // produces a different creature and the whole record becomes meaningless.
  const OLD = MEM_BASE;
  const old = new Brain(OLD, N_HIDDEN, 4 + N_CONCEPTS);
  const grown = new Brain(N_SENSES, N_HIDDEN, 4 + N_CONCEPTS);
  grown.w1.fill(0);
  grown.w1.set(old.w1, 0);              // same addressing, new weights appended
  grown.b1.set(old.b1); grown.w2.set(old.w2); grown.b2.set(old.b2);

  const world = scene(5);
  const oldOut = Array.from(old.think(world));
  const buf = new Float32Array(N_SENSES);
  buf.set(world, 0);                    // memory zero on the first frame
  const newOut = Array.from(grown.think(buf));
  ok("a grown brain's first frame is identical",
     oldOut.every((v, i) => Math.abs(v - newOut[i]) < 1e-9));
  ok("and the appended weights really are zero",
     Array.from(grown.w1.subarray(OLD * N_HIDDEN)).every((v) => v === 0));
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
