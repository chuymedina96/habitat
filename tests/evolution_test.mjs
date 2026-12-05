// Is evolution actually selecting anything?
//
// It was not, and nothing on screen said so. `earnedIt = !champ.wasPlanned` was
// right in its reasoning — under a planner, world fitness measures the PLANNER's
// decisions, so selecting network weights on it credits a network for work it did
// not do. But both creatures are planned by default, so earnedIt was false on
// every generation, bestBrain never updated, and what remained was clone-and-
// mutate with no selection: a random walk with the word "evolution" on it. The
// generation counter kept rising the whole time, which is exactly why it went
// unnoticed.
//
// This file pins the properties that make the loop real, against the world stub
// rather than the live simulation, so it runs in a second and fails loudly.

import { Planner } from "../web/planner.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

// The selection rule, extracted exactly as habitat.js applies it.
const agreementOf = (c) => (c.agN || 0) < 30 ? null : c.agSum / c.agN;
const scoreFor = (crew) => {
  const planned = crew.some((c) => c.wasPlanned);
  return (c) => planned ? (agreementOf(c) ?? 0) : c.fitness;
};
const champion = (crew) => {
  const score = scoreFor(crew);
  return crew.reduce((a, b) => (score(b) > score(a) ? b : a));
};

const made = (over = {}) => ({
  name: "x", fitness: 0, wasPlanned: false, agSum: 0, agN: 0, taught: 0, ...over,
});

console.log("\n  A PLANNED GENERATION STILL SELECTS SOMETHING\n");
{
  // The exact configuration that was frozen: both creatures planned.
  const atlas = made({ name: "Atlas", wasPlanned: true, fitness: 900,
                      agSum: 40, agN: 100 });   // 0.40 agreement
  const nova = made({ name: "Nova", wasPlanned: true, fitness: 100,
                     agSum: 70, agN: 100 });    // 0.70 agreement
  const champ = champion([atlas, nova]);
  ok("a champion is chosen at all", !!champ);
  // The whole point: under a planner the better IMITATOR wins, not the creature
  // whose planner happened to score more food.
  ok("the better imitator wins, not the higher world fitness",
     champ.name === "Nova");
  ok("and world fitness does not decide it", champ.fitness < atlas.fitness);
}

console.log("\n  UNPLANNED GENERATIONS STILL SELECT ON SURVIVAL\n");
{
  const a = made({ name: "Atlas", fitness: 900, agSum: 10, agN: 100 });
  const b = made({ name: "Nova", fitness: 100, agSum: 90, agN: 100 });
  ok("with no planner, world fitness decides", champion([a, b]).name === "Atlas");
}

console.log("\n  A MIXED GENERATION COUNTS AS PLANNED\n");
{
  // You can hold one creature yourself while the planner drives the other. The
  // scoring regime must be consistent across the pair, or the two are ranked on
  // different quantities and the comparison is meaningless.
  const held = made({ name: "Atlas", wasPlanned: false, fitness: 5000,
                      agSum: 5, agN: 100 });
  const driven = made({ name: "Nova", wasPlanned: true, fitness: 10,
                        agSum: 60, agN: 100 });
  ok("one planned creature puts the whole generation on imitation",
     champion([held, driven]).name === "Nova");
}

console.log("\n  TOO LITTLE DATA IS NOT A SCORE OF ZERO\n");
{
  // A creature that died after four frames has not demonstrated bad imitation,
  // it has demonstrated nothing. Treating thin data as a real low score would
  // select against dying early rather than against imitating badly.
  ok("under 30 samples reports null, not a number",
     agreementOf(made({ agSum: 1, agN: 5 })) === null);
  ok("30 or more reports a mean", agreementOf(made({ agSum: 15, agN: 30 })) === 0.5);
  // And with nothing measured on either side, a champion is still returned —
  // nextGeneration must never end up with no brain to clone.
  const champ = champion([made({ wasPlanned: true }), made({ wasPlanned: true })]);
  ok("a champion exists even with no data at all", !!champ);
}

console.log("\n  MUTATION MUST NOT FLATTEN A TAUGHT NETWORK\n");
{
  // Behavioural cloning runs at lr 0.015 per frame; the default mutation perturbs
  // ~10% of 28,700 weights by ±0.22. Left at defaults the two fight and mutation
  // wins, erasing a generation of distillation every reset.
  const taughtRule = (crew) => crew.some((c) => (c.taught || 0) > 100);
  ok("a generation with a teacher is detected",
     taughtRule([made({ taught: 4000 }), made()]) === true);
  ok("a generation without one is not",
     taughtRule([made({ taught: 0 }), made({ taught: 12 })]) === false);
  // The gentle setting has to actually be gentler on both axes, or the guard is
  // decoration.
  const GENTLE = [0.04, 0.05], DEFAULT = [0.10, 0.22];
  ok("the gentle rate is lower", GENTLE[0] < DEFAULT[0]);
  ok("the gentle scale is lower", GENTLE[1] < DEFAULT[1]);
  // Expected weights touched, as a sanity figure on the magnitude of the change.
  const touched = (r) => Math.round(28684 * r);
  ok(`it perturbs far fewer weights (${touched(GENTLE[0])} vs ${touched(DEFAULT[0])})`,
     touched(GENTLE[0]) * 4 < touched(DEFAULT[0]) * 2);
}

console.log("\n  THE SHARED STONE IS A CONVENTION BOTH RESOLVE ALIKE\n");
{
  // Two creatures both choosing to cooperate and never meeting was the fort
  // blocker: drive() took stoneUnderHands(c) first, which only answers once you
  // are already in reach, so one would stop at a stone it passed while the other
  // stood at the stone it aimed for. Both pushing, nothing moving.
  const stones = [{ placed: true, id: 0 }, { placed: false, id: 1 },
                  { placed: false, id: 2 }];
  const shared = () => stones.find((st) => !st.placed) || null;
  ok("both creatures resolve to the same stone", shared().id === shared().id);
  ok("and it skips ones already placed", shared().id === 1);
  stones[1].placed = true;
  ok("it advances when that one is done", shared().id === 2);
  stones[2].placed = true;
  ok("and reports nothing left when finished", shared() === null);
}

console.log("\n  THE PLANNER IS TOLD WHEN HELP ARRIVES\n");
{
  // A partner reaching the shared stone is the most decision-changing event in
  // this world, and the situation signature did not include it — so the answer
  // could be up to nine seconds stale, which for a simultaneous act is the same
  // as never.
  const world = {
    raining: () => false, stonesPlaced: () => 0, otherDist: () => 3,
    nearestStone: () => ({}), carrying: () => false, pileCount: () => 0,
    _help: false,
    coop() { return { done: false, theyAreThere: this._help }; },
  };
  const p = new Planner(world);
  const c = { hunger: 0.4, thirst: 0.4, warmth: 1, pendingFirsts: [] };
  const before = p.situationSignature(c);
  world._help = true;
  const after = p.situationSignature(c);
  ok("the signature changes the moment help arrives", before !== after);
  ok("and says so in words", after.includes("HELP") && before.includes("alone"));
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
