// Inheritance, and the operator that is easy to get plausibly wrong.
//
// Crossover is the piece worth testing hardest. Per-weight crossover is the obvious
// implementation and it is close to noise for a network: two brains that both work
// have no reason to use hidden unit 7 for the same purpose, so mixing weight 4 of
// unit 7 from one parent with weight 5 of the same unit from the other combines
// halves of two unrelated features. That is the competing conventions problem, and
// nothing about the resulting child LOOKS broken — it just never inherits anything.
//
// So these assert the structural property that makes unit-level crossover worth
// doing: every weight a child has must be traceable to one parent, and every hidden
// unit must arrive intact rather than averaged.

import { Brain } from "../web/brain.js";
import { crossover, canMate, maturity, ADULT, nameChild, resetNames,
         lineageOf, describeLineage, needsFeeding, MEALS_TO_GROW }
  from "../web/lineage.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

// Small but real shape, so the strides are exercised rather than trivial.
const IN = 12, HID = 6, OUT = 4;
const fill = (brain, v) => {
  brain.w1.fill(v); brain.b1.fill(v); brain.w2.fill(v); brain.b2.fill(v);
  return brain;
};
const mk = (v) => fill(new Brain(IN, HID, OUT), v);

console.log("\n  A UNIT ARRIVES WHOLE, FROM ONE PARENT\n");
{
  // Parents filled with 1 and 2, so the origin of every number is visible.
  const a = mk(1), b = mk(2), child = new Brain(IN, HID, OUT);
  const { from } = crossover(a, b, child, () => 0.4);   // always parent A
  ok("a deterministic draw takes every unit from one parent",
     from.every((f) => f === 0));
  ok("and every incoming weight is that parent's",
     Array.from(child.w1).every((v) => v === 1));
  ok("and every outgoing weight too",
     Array.from(child.w2).every((v) => v === 1));

  const child2 = new Brain(IN, HID, OUT);
  crossover(a, b, child2, () => 0.6);                    // always parent B
  ok("the other draw takes the other parent",
     Array.from(child2.w1).every((v) => v === 2));
}
{
  // Alternating units: this is the test that catches per-weight mixing, because a
  // unit that came from A must have ALL of its weights from A.
  const a = mk(1), b = mk(2), child = new Brain(IN, HID, OUT);
  let n = 0;
  const { from } = crossover(a, b, child, () => (n++ % 2 ? 0.9 : 0.1));
  let intact = true;
  for (let j = 0; j < HID; j++) {
    const want = from[j] === 0 ? 1 : 2;
    for (let i = 0; i < IN; i++) {
      if (child.w1[i * HID + j] !== want) intact = false;
    }
    if (child.b1[j] !== want) intact = false;
    for (let k = 0; k < OUT; k++) {
      if (child.w2[j * OUT + k] !== want) intact = false;
    }
  }
  ok("each unit's incoming, bias and outgoing all come from the same parent", intact);
  ok("and both parents actually contributed",
     from.includes(0) && from.includes(1));
  // Output biases belong to no hidden unit, so they must come as a block.
  const b2 = Array.from(child.b2);
  ok("output biases are not mixed across parents",
     b2.every((v) => v === b2[0]));
}
{
  // Nothing may be invented. Every value in a child must exist in a parent.
  const a = new Brain(IN, HID, OUT), b = new Brain(IN, HID, OUT);
  const child = new Brain(IN, HID, OUT);
  crossover(a, b, child);
  const pool = new Set([...a.w1, ...a.b1, ...a.w2, ...a.b2,
                        ...b.w1, ...b.b1, ...b.w2, ...b.b2]);
  const all = [...child.w1, ...child.b1, ...child.w2, ...child.b2];
  ok("every weight in the child came from a parent — nothing averaged",
     all.every((v) => pool.has(v)));
  ok("and the child is finite throughout", all.every(Number.isFinite));
}
{
  // Two identical parents must produce an identical child, whatever the draws.
  const a = mk(3), b = mk(3), child = new Brain(IN, HID, OUT);
  crossover(a, b, child, Math.random);
  ok("identical parents give an identical child",
     Array.from(child.w1).every((v) => v === 3));
}

console.log("\n  GROWING UP TAKES TIME *AND* FOOD\n");
// Age alone used to be enough, and it made children furniture: they grew on a timer
// whether anybody looked after them or not, so being born was the whole story and
// being raised was nothing. Growth is now whichever of the two is further behind.
const FED = MEALS_TO_GROW;
ok("a newborn has no capability", maturity(0, 0) === 0);
ok("age alone does not grow a child", maturity(1000, 0) === 0);
ok("food alone does not grow a child either", maturity(0, FED) === 0);
ok("nor does food without enough time", maturity(2, FED) < ADULT);
ok("both together do", maturity(45, FED) >= ADULT);
ok("maturity rises with age once fed", maturity(20, FED) > maturity(10, FED));
ok("and with food at a given age",
   maturity(45, FED) > maturity(45, 1));
ok("and caps at 1", maturity(1000, FED) === 1);
ok("a half-fed child is held back by the food, not the clock",
   Math.abs(maturity(1000, 1) - 1 / FED) < 1e-9);
ok("a starved child never becomes an adult", maturity(1e6, 0) < ADULT);

console.log("\n  WHO NEEDS FEEDING\n");
{
  const child = { alive: true, parents: ["Atlas", "Nova"], age: 10, nourish: 0 };
  ok("an unfed child needs feeding", needsFeeding(child) === true);
  ok("a fed and grown one does not",
     needsFeeding({ ...child, age: 60, nourish: FED }) === false);
  // Founders were never children and must never be treated as ones.
  ok("a founder never needs feeding",
     needsFeeding({ alive: true, parents: null, age: 1, nourish: 0 }) === false);
  ok("a dead child does not", needsFeeding({ ...child, alive: false }) === false);
  ok("and nothing at all does not throw", needsFeeding(null) === false);
}

console.log("\n  WHO MAY BREED, AND WHY NOT\n");
{
  // Grown because they were fed, which is now what "adult" means.
  const adult = (over = {}) => ({ alive: true, age: 100, nourish: MEALS_TO_GROW,
                                  hunger: 0.3, thirst: 0.3, warmth: 1,
                                  matedAt: -1e9, ...over });
  const world = { population: 2, cap: 8, now: 1000, cooldown: 60, range: 3,
                  dist: () => 1 };
  ok("two fed adults beside each other may breed",
     canMate(adult(), adult(), world) === null);
  // Every refusal has to name itself: "why is the population not growing" is the
  // first question anybody asks, and a bare false cannot answer it.
  ok("a missing partner is refused rather than throwing",
     canMate(adult(), null, world) === "one of them is not there");
  const same = adult();
  ok("the same creature twice is refused", canMate(same, same, world) === "same creature");
  ok("a dead one is refused", canMate(adult({ alive: false }), adult(), world)
     === "one is dead");
  ok("the young are refused", canMate(adult({ age: 5 }), adult(), world) === "too young");
  // A creature that was born but never fed enough is not an adult however old it is.
  ok("an unfed grown-up is still too young",
     canMate(adult({ nourish: 0 }), adult(), world) === "too young");
  ok("the hungry are refused",
     canMate(adult({ hunger: 0.9 }), adult(), world) === "not well enough fed");
  ok("the thirsty are refused",
     canMate(adult({ thirst: 0.8 }), adult(), world) === "not well enough fed");
  ok("the freezing are refused",
     canMate(adult({ warmth: 0.2 }), adult(), world) === "not well enough fed");
  ok("a full world is refused",
     canMate(adult(), adult(), { ...world, population: 8 }) === "at the population cap");
  ok("a recent parent is refused",
     canMate(adult({ matedAt: 990 }), adult(), world) === "too soon for one of them");
  ok("distance is refused",
     canMate(adult(), adult(), { ...world, dist: () => 50 }) === "too far apart");
  // The cooldown must expire, or a pair breeds once and never again.
  ok("and the cooldown does expire",
     canMate(adult({ matedAt: 900 }), adult(), world) === null);
}

console.log("\n  NAMES AND LINEAGE\n");
{
  resetNames();
  ok("the first child is Orion", nameChild([]) === "Orion");
  ok("names are not reused", nameChild(["Orion"]) === "Lyra");
  ok("and the list is worked through in order",
     nameChild(["Orion", "Lyra", "Vega"]) === "Rigel");
  // Past the list it must still produce something, and something that does not
  // read as a bug.
  const allTaken = ["Orion", "Lyra", "Vega", "Rigel", "Altair", "Mira", "Sirius",
                    "Deneb", "Castor", "Electra", "Polaris", "Maia", "Antares",
                    "Carina", "Draco", "Talitha"];
  const extra = nameChild(allTaken);
  ok("past the list a name is still produced", typeof extra === "string" && extra.length > 0);
  ok("and it is not one already taken", !allTaken.includes(extra));
}
{
  const child = { id: 3, name: "Orion", parents: ["Atlas", "Nova"], bornGen: 4,
                  bornAt: 600, inherited: "learned" };
  const L = lineageOf(child);
  ok("lineage keeps both parents", L.parentA === "Atlas" && L.parentB === "Nova");
  ok("and the generation it was born in", L.bornGen === 4);
  ok("and which inheritance mode made it", L.inherited === "learned");
  ok("a founder is described as having no parents",
     lineageOf({ id: 1, name: "Atlas" }).parentA === null);
  ok("and reads as one", describeLineage({ name: "Atlas" }).includes("simply here"));
  ok("a child reads with its parents",
     describeLineage(child) === "Orion, of Atlas and Nova");
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
