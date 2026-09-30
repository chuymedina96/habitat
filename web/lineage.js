// Birth, inheritance, and who anybody's parents were.
//
// Until now "generation" meant a stopwatch. nextGeneration() fired every 150
// seconds regardless of what had happened, wiped both brains, and cloned them from
// whichever scored higher. Nobody was born, and nobody's death mattered — dying just
// ended the round early. A lineage that continues BECAUSE a creature survived long
// enough to reproduce is evolution; a timer that clones the leader is a stopwatch
// with mutation attached.
//
// This is also where the project gets a genuinely new question it can answer rather
// than assert. The network learns twice over: within a life, by imitating the
// planner, and across lives, by selection. So when two creatures have a child, does
// it inherit what its parents LEARNED, or what they were BORN with?
//
//   learned   Lamarckian. A life's experience is passed on directly.
//   born      Darwinian. Only the starting weights breed; learning dies with you.
//
// Both are one flag, both are recorded per run, and the database can now compare
// them. Which is better here is not obvious and is not for me to decide by writing
// a comment about it.

// Named in order, then generated. The first several are the ones the story would
// have used, which is the whole reason the Eden framing is worth anything: it
// carries a structure people already recognise.
const NAMES = [
  "Cain", "Abel", "Seth", "Enosh", "Kenan", "Enoch", "Irad", "Lamech",
  "Jabal", "Jubal", "Naamah", "Tubal", "Adah", "Zillah", "Noah", "Shem",
];

let coined = 0;

/** A name nobody in `taken` is using. */
export function nameChild(taken = []) {
  const used = new Set(taken);
  for (const n of NAMES) if (!used.has(n)) return n;
  // Past the list, numbered rather than invented — a made-up name reads as a bug.
  coined += 1;
  return `Child ${coined + NAMES.length}`;
}

export function resetNames() { coined = 0; }

/**
 * Crossover at the level of hidden UNITS, not individual weights.
 *
 * Uniform per-weight crossover is the obvious choice and it is the wrong one for a
 * network. Two brains that both work have no reason to use hidden unit 7 for the
 * same thing — the units are permuted arbitrarily by mutation, so mixing weight 4
 * of unit 7 from one parent with weight 5 of unit 7 from the other combines halves
 * of two unrelated features. That is the competing conventions problem, and it makes
 * per-weight crossover close to noise.
 *
 * A whole unit is a functional piece: its incoming weights decide what it detects
 * and its outgoing weights decide what that causes. Taking units intact means a
 * child inherits recognisable behaviours from each parent rather than an average of
 * two things that were never comparable.
 *
 * @param a parent brain {w1,b1,w2,b2,shape}
 * @param b the other parent
 * @param out a brain of the same shape to write into
 * @param rand injectable, so a test can make this deterministic
 */
export function crossover(a, b, out, rand = Math.random) {
  const [nIn, nHid, nOut] = out.shape;
  const from = [];
  for (let j = 0; j < nHid; j++) {
    const src = rand() < 0.5 ? a : b;
    from.push(src === a ? 0 : 1);
    // Incoming: the column of w1 that feeds this unit. w1 is [input * nHid + hid],
    // so a unit's inputs are strided, not contiguous.
    for (let i = 0; i < nIn; i++) {
      out.w1[i * nHid + j] = src.w1[i * nHid + j];
    }
    out.b1[j] = src.b1[j];
    // Outgoing: the row of w2 this unit drives.
    for (let k = 0; k < nOut; k++) {
      out.w2[j * nOut + k] = src.w2[j * nOut + k];
    }
  }
  // Output biases are not owned by any hidden unit, so they come from one parent
  // as a block rather than being mixed into nonsense.
  const bSrc = rand() < 0.5 ? a : b;
  for (let k = 0; k < nOut; k++) out.b2[k] = bSrc.b2[k];
  return { out, from };
}

/**
 * How grown a creature is. 0 at birth, 1 as an adult.
 *
 * Time AND food, whichever is further behind. Age alone was the first version and it
 * made children furniture: they grew on a timer whether anybody looked after them or
 * not, so being born was the whole story and being raised was nothing.
 *
 * A child cannot feed itself. So growth needs meals it did not get for itself, which
 * makes care a real act with a real cost — and neglect a real outcome with a real
 * consequence. Nothing in the prompts tells anybody to be a good parent; a lineage
 * that does not feed its children simply does not have descendants.
 *
 * @param age      seconds alive
 * @param nourish  meals received from an adult
 */
export function maturity(age, nourish = 0, growUp = 45, meals = 3) {
  if (!(age > 0)) return 0;
  return Math.max(0, Math.min(1, Math.min(age / growUp, nourish / meals)));
}

/** Meals a child needs before it can look after itself. */
export const MEALS_TO_GROW = 3;

/** Is this one too young to have got its own food? */
export function needsFeeding(c) {
  return !!c && c.alive && !!c.parents
      && maturity(c.age, c.nourish || 0) < ADULT;
}

export const ADULT = 0.6;        // below this it cannot breed or move a stone

/**
 * May these two have a child right now?
 *
 * Returns a reason string when not, rather than a bare false, because "why did they
 * not breed" is the first question anybody asks of a population that is not growing
 * — and a boolean cannot answer it.
 */
export function canMate(a, b, world) {
  if (!a || !b) return "one of them is not there";
  if (a === b) return "same creature";
  if (!a.alive || !b.alive) return "one is dead";
  if (world.population >= world.cap) return "at the population cap";
  if (maturity(a.age, a.nourish) < ADULT || maturity(b.age, b.nourish) < ADULT) {
    return "too young";
  }
  // Breeding while starving is how a population kills itself, and a creature with
  // nothing to spare should be finding food. Comfort is the precondition.
  const spare = (c) => c.hunger < 0.6 && c.thirst < 0.6 && c.warmth > 0.5;
  if (!spare(a) || !spare(b)) return "not well enough fed";
  if (world.now - (a.matedAt || -1e9) < world.cooldown) return "too soon for one of them";
  if (world.now - (b.matedAt || -1e9) < world.cooldown) return "too soon for one of them";
  if (world.dist(a, b) > world.range) return "too far apart";
  return null;                   // null means yes
}

/**
 * One row describing where a creature came from.
 *
 * Kept as data rather than a sentence so the database can group by it. The sentence
 * is built for display from these fields, never stored instead of them.
 */
export function lineageOf(c) {
  return {
    id: c.id,
    name: c.name,
    parentA: c.parents ? c.parents[0] : null,
    parentB: c.parents ? c.parents[1] : null,
    bornGen: c.bornGen ?? 0,
    bornAt: c.bornAt ?? 0,
    inherited: c.inherited || "founder",
  };
}

/** "Cain, of Adam and Eve" — for the log and the panel. */
export function describeLineage(c) {
  if (!c.parents) return `${c.name}, who was simply here`;
  return `${c.name}, of ${c.parents[0]} and ${c.parents[1]}`;
}
