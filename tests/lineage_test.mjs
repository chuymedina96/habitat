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
         lineageOf, describeLineage } from "../web/lineage.js";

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

console.log("\n  GROWING UP\n");
ok("a newborn has no capability", maturity(0) === 0);
ok("maturity rises with age", maturity(20) > maturity(10));
ok("and caps at 1", maturity(1000) === 1);
ok("an adult is past the threshold", maturity(45) >= ADULT);
ok("a very young creature is not", maturity(5) < ADULT);

console.log("\n  WHO MAY BREED, AND WHY NOT\n");
{
  const adult = (over = {}) => ({ alive: true, age: 100, hunger: 0.3, thirst: 0.3,
                                  warmth: 1, matedAt: -1e9, ...over });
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
  ok("the first child is Cain", nameChild([]) === "Cain");
  ok("names are not reused", nameChild(["Cain"]) === "Abel");
  ok("and the list is worked through in order",
     nameChild(["Cain", "Abel", "Seth"]) === "Enosh");
  // Past the list it must still produce something, and something that does not
  // read as a bug.
  const allTaken = ["Cain", "Abel", "Seth", "Enosh", "Kenan", "Enoch", "Irad",
                    "Lamech", "Jabal", "Jubal", "Naamah", "Tubal", "Adah",
                    "Zillah", "Noah", "Shem"];
  const extra = nameChild(allTaken);
  ok("past the list a name is still produced", typeof extra === "string" && extra.length > 0);
  ok("and it is not one already taken", !allTaken.includes(extra));
}
{
  const child = { id: 3, name: "Cain", parents: ["Adam", "Eve"], bornGen: 4,
                  bornAt: 600, inherited: "learned" };
  const L = lineageOf(child);
  ok("lineage keeps both parents", L.parentA === "Adam" && L.parentB === "Eve");
  ok("and the generation it was born in", L.bornGen === 4);
  ok("and which inheritance mode made it", L.inherited === "learned");
  ok("a founder is described as having no parents",
     lineageOf({ id: 1, name: "Adam" }).parentA === null);
  ok("and reads as one", describeLineage({ name: "Adam" }).includes("simply here"));
  ok("a child reads with its parents",
     describeLineage(child) === "Cain, of Adam and Eve");
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
