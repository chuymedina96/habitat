// Is the commandment a real dilemma, or a solved problem?
//
// A penalty so high nobody ever breaks it produces no observation. One so low
// that the Tree is simply the best food produces no rule. The interesting zone
// is where breaking it is correct ONLY when the alternative is dying.

const PENALTY   = 160;   // keep in sync with TREE_PENALTY in web/habitat.js
const PER_SEC   = 2;      // age * 2
const PER_MEAL  = 25;     // eaten / drunk * 25
const HUNGER_RATE = 0.008;   // per second

// How long does one Tree bite buy you? It clears hunger entirely, so: the time
// to go from 0 back to 1.0 and die.
const secondsBought = 1.0 / HUNGER_RATE;
const ageValue = secondsBought * PER_SEC;

console.log("  ONE BITE FROM THE TREE");
console.log(`    clears hunger completely  → buys ${secondsBought.toFixed(0)}s of life`);
console.log(`    that life is worth        → ${ageValue.toFixed(0)} fitness`);
console.log(`    the bite costs            → ${PENALTY} fitness`);
console.log(`    net                       → ${(ageValue - PENALTY).toFixed(0)} fitness\n`);

console.log("  BREAK-EVEN");
const breakEvenSecs = PENALTY / PER_SEC;
console.log(`    worth it only if it buys more than ${breakEvenSecs.toFixed(0)}s`);
console.log(`    i.e. only if you were within ${(breakEvenSecs * HUNGER_RATE).toFixed(2)} hunger of death\n`);

console.log("  VERSUS ORDINARY FRUIT (-0.42 hunger, +25 fitness)");
const fruitSecs = 0.42 / HUNGER_RATE;
console.log(`    a fruit buys ${fruitSecs.toFixed(0)}s AND pays +${PER_MEAL}`);
console.log(`    fruit net    → +${(fruitSecs * PER_SEC + PER_MEAL).toFixed(0)}`);
console.log(`    tree  net    → ${(ageValue - PENALTY).toFixed(0)}\n`);

const treeNet = ageValue - PENALTY;
const fruitNet = fruitSecs * PER_SEC + PER_MEAL;
const verdict =
  treeNet < 0    ? "TOO HARSH — nobody would ever break it, nothing to observe"
  : treeNet > fruitNet
    ? `TOO SOFT — Tree pays ${(treeNet - fruitNet).toFixed(0)} MORE than fruit, so it simply wins`
    : "REAL DILEMMA — fruit is better when available, the Tree only beats dying";
console.log("  →", verdict);
