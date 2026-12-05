// Does the creature actually learn from what happened, and is the voice's
// record an honest comparison?
//
// Both claims made by this feature are measurement claims, which is exactly the
// kind that rots silently. "The creature learned that follow_other does not
// work" is either a fact about counted outcomes or it is a sentence I wrote in a
// prompt and then believed. This test is the difference.
//
// The second claim is the one that matters more. The whole god-interface
// experiment rests on the comparison between "your condition while doing what
// the voice asked" and "your condition while doing what you chose" being fair —
// same units, same kind of interval, no thumb on the scale. A bug that flattered
// the voice would produce a creature that trusts you for no reason, and the
// result would look exactly like success.

import { Planner } from "../web/planner.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

// A world stub. The planner only reads it, and only through these accessors.
const world = {
  carrying: (c) => !!c.carrying, pileCount: () => world._pile,
  stonesPlaced: () => world._stones, otherDist: () => world._otherDist,
  _pile: 0, _stones: 0, _otherDist: 10,
};
const creature = (over = {}) => ({
  name: "Atlas", hunger: 0.4, thirst: 0.3, warmth: 1, eaten: 0,
  carrying: false, sheltered: false, seen: new Set(), ...over,
});

console.log("\n  JUDGING AN OUTCOME\n");

// Each goal is judged by the thing it was actually for. A generic test would be
// wrong for every one of them.
{
  const a = { eaten: 0, hunger: 0.8, thirst: 0.5, carrying: false, pile: 0,
              stones: 0, otherDist: 20, sheltered: false, known: 1, warmth: 1 };
  ok("eat counts as worked when something was eaten",
     Planner.judge("eat", a, { ...a, eaten: 1 }) === true);
  ok("eat counts as failed when nothing changed",
     Planner.judge("eat", a, { ...a }) === false);
  ok("drink needs thirst to actually fall",
     Planner.judge("drink", a, { ...a, thirst: 0.2 }) === true
     && Planner.judge("drink", a, { ...a, thirst: 0.49 }) === false);
  ok("get_branch needs hands to end up full",
     Planner.judge("get_branch", a, { ...a, carrying: true }) === true
     && Planner.judge("get_branch", a, { ...a }) === false);
  ok("carry_to_pile needs the pile to grow",
     Planner.judge("carry_to_pile", a, { ...a, pile: 1 }) === true);
  ok("push_stone needs a stone to have actually moved",
     Planner.judge("push_stone", a, { ...a, stones: 1 }) === true
     && Planner.judge("push_stone", a, { ...a }) === false);
  ok("follow_other needs real closing, not a step",
     Planner.judge("follow_other", a, { ...a, otherDist: 5 }) === true
     && Planner.judge("follow_other", a, { ...a, otherDist: 19 }) === false);
  ok("go_look needs something genuinely new",
     Planner.judge("go_look", a, { ...a, known: 2 }) === true
     && Planner.judge("go_look", a, { ...a }) === false);
  // The ones that cannot fail must not be scored, or the record fills with
  // successes that mean nothing and every lesson gets diluted.
  ok("explore is not scored at all", Planner.judge("explore", a, a) === null);
  ok("wait is not scored at all", Planner.judge("wait", a, a) === null);
}

console.log("\n  LEARNING FROM IT\n");

{
  const p = new Planner(world);
  const c = creature();
  // Four honest failures: it chose follow_other and the other never came.
  for (let i = 0; i < 4; i++) {
    p.plan = { goal: "follow_other" };
    p.before = p.snapshot(c);
    p.startedAt = performance.now();
    world._otherDist = 10;                 // unchanged — nobody came
    p.settle(c);
  }
  const lesson = p.lessons().find((l) => l.startsWith("follow_other"));
  ok("a repeated failure becomes a stated lesson", !!lesson);
  ok("and the lesson reports the real count", lesson === "follow_other: worked 0 of 4 times");

  // One attempt is not a pattern, and reporting it as one would teach the
  // creature superstition from a single coincidence.
  const q = new Planner(world);
  q.plan = { goal: "drink" };
  q.before = q.snapshot(c);
  q.startedAt = performance.now();
  q.settle(c);
  ok("a single attempt is not yet a lesson", q.lessons().length === 0);
}

console.log("\n  THE VOICE'S RECORD\n");

{
  // Nothing may be claimed before both sides have been observed. Reporting one
  // bucket alone is precisely the unfounded conclusion the mechanism exists to
  // avoid.
  const p = new Planner(world);
  const c = creature();
  ok("no verdict before there is anything to compare", p.voiceRecord() === null);

  const settleAs = (pl, fromVoice, goal, mutate) => {
    pl.plan = { goal };
    pl.before = pl.snapshot(c);
    pl.startedAt = performance.now() - 1000;   // a one-second plan
    pl.fromVoice = fromVoice;
    mutate();
    pl.settle(c);
  };

  // Two plans taken at the voice's request that left it much worse off, and two
  // of its own that cost it little.
  for (let i = 0; i < 2; i++) {
    settleAs(p, true, "explore", () => { c.hunger += 0.2; });
    settleAs(p, false, "explore", () => { c.hunger += 0.01; });
  }
  const r = p.voiceRecord();
  ok("a verdict appears once both sides are observed", r !== null);
  ok("the voice's own occasions are counted", r.n === 2);
  ok("listening measurably worse shows as worse", r.voice > r.own);

  // And the opposite has to be reachable, or the measurement is decoration.
  const q = new Planner(world);
  const d = creature();
  const settleQ = (fromVoice, mutate) => {
    q.plan = { goal: "explore" };
    q.before = q.snapshot(d);
    q.startedAt = performance.now() - 1000;
    q.fromVoice = fromVoice;
    mutate();
    q.settle(d);
  };
  for (let i = 0; i < 2; i++) {
    settleQ(true, () => { d.thirst = Math.max(0, d.thirst - 0.1); });
    settleQ(false, () => { d.thirst += 0.15; });
  }
  const r2 = q.voiceRecord();
  ok("good instructions show as better than its own judgement", r2.voice < r2.own);
}

console.log("\n  UNFINISHED BUSINESS\n");

{
  // settle() runs from think(), which can be entered before any plan exists.
  const p = new Planner(world);
  const c = creature();
  let threw = false;
  try { p.settle(c); } catch { threw = true; }
  ok("settling with no plan in flight is harmless", !threw);
  ok("and records nothing", p.ledger.own.n === 0 && p.ledger.voice.n === 0);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
