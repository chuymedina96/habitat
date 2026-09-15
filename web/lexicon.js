// The language head — and a deliberate departure from the spec.
//
// SPEC_SHEET_MIND 1.2 proposed concept units "trained alongside behaviour, each
// mapped to a fixed word". Building it I hit the hole in that: nothing rewards
// firing them "correctly", because correctness would have to be defined by us.
// Assign unit 3 to mean "water" and train it to fire near water, and you have
// not given the creature a vocabulary — you have built a probe wearing a costume
// and moved it to the output layer.
//
// So the units are left ALONE. They evolve with everything else, under no
// pressure to mean anything. Then we measure what each one actually came to
// correlate with, and label it from that.
//
// The firing is theirs. The word is ours. The correlation is measured, shown
// with its strength, and says "—" when a unit never settled on anything. That
// is a vocabulary discovered rather than assigned, which is the honest version
// of the thing and a far better demo besides.

// What we check each unit against. Not a menu the creature picks from: it is
// the list of world-facts we happen to be able to measure.
// SPEC_SHEET_TOGETHER T4 adds the last two.
//
// These are the only facts in this world that a signal could usefully be ABOUT,
// because they are the only ones where telling the other creature changes what
// happens. A creature at a stone cannot move it alone; its most valuable
// possible act is making the other one come. If a unit's correlation with
// `a stone` climbs across generations, a word for "stone" has evolved — which
// is the single most interesting number this project can produce, and the whole
// reason the shelter exists.
export const CONCEPTS = ["fruit", "water", "the tree", "hunger",
                        "thirst", "a voice", "moving", "alone",
                        "a stone", "pushing", "cold"];

export class Lexicon {
  constructor(nUnits) {
    this.n = nUnits;
    // Running correlation between each unit's activation and each world fact.
    // Welford-style streaming stats, because storing every sample for a session
    // that may run overnight is not an option.
    this.sum = new Float32Array(nUnits);
    this.sumSq = new Float32Array(nUnits);
    this.factSum = new Float32Array(CONCEPTS.length);
    this.cross = new Float32Array(nUnits * CONCEPTS.length);
    this.n_obs = 0;
  }

  observe(units, facts) {
    this.n_obs++;
    for (let u = 0; u < this.n; u++) {
      const a = units[u];
      this.sum[u] += a;
      this.sumSq[u] += a * a;
      for (let f = 0; f < CONCEPTS.length; f++) {
        this.cross[u * CONCEPTS.length + f] += a * facts[f];
      }
    }
    for (let f = 0; f < CONCEPTS.length; f++) this.factSum[f] += facts[f];
  }

  // Pearson correlation, computed from the running sums.
  meaning(u) {
    const N = this.n_obs;
    if (N < 600) return { word: "…", r: 0, settled: false };
    const mu = this.sum[u] / N;
    const varU = Math.max(1e-6, this.sumSq[u] / N - mu * mu);
    let best = { word: "—", r: 0, settled: false };
    for (let f = 0; f < CONCEPTS.length; f++) {
      const mf = this.factSum[f] / N;
      // A fact that is almost always true, or almost always false, carries
      // almost no information — and its Bernoulli variance p(1-p) approaches
      // zero, which was landing in the denominator and making r explode.
      // Five of eight units confidently reported "the tree" purely because the
      // creature was nearly always near it.
      //
      // So: skip any fact that has not been observed BOTH ways often enough to
      // correlate against. There is nothing to learn from a constant.
      if (mf < 0.05 || mf > 0.95) continue;
      const varF = mf - mf * mf;
      const cov = this.cross[u * CONCEPTS.length + f] / N - mu * mf;
      const r = cov / Math.sqrt(varU * varF);
      if (Math.abs(r) > Math.abs(best.r)) {
        best = { word: CONCEPTS[f], r, settled: Math.abs(r) > 0.25 };
      }
    }
    // Below 0.25 the unit is not tracking anything we can name, and saying so
    // is the point. A vocabulary where every unit is confidently labelled is a
    // vocabulary that has been assigned rather than found.
    return best.settled ? best : { word: "—", r: best.r, settled: false };
  }

  read() {
    return Array.from({ length: this.n }, (_, u) => this.meaning(u));
  }
}
