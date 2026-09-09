// Probes — measuring what is actually in the creature's head.
//
// This is the honest half of the thought system (SPEC_SHEET_MIND section 1.1).
// The LLM narration reads well but proves nothing on its own. A probe proves
// something: it is a classifier trained to predict a fact about the WORLD using
// ONLY the 32 hidden activations. Nothing else. No vision, no position.
//
// If it reaches 90% accuracy, that information demonstrably exists inside the
// network. That is a measurement, not a claim. If it sits at 55% — chance, for
// a balanced binary — the creature is not representing that fact at all, and
// the panel says so.
//
// Accuracy is ALWAYS shown. A thought reported at 52% and one at 97% are
// different claims about a mind, and hiding that difference is precisely where
// honest interpretability quietly becomes theatre.

const LR = 0.06;

class Probe {
  constructor(name, nIn) {
    this.name = name;
    this.w = new Float32Array(nIn);
    this.b = 0;
    this.p = 0.5;
    // Exponential moving accuracy, not a lifetime average. The brain changes
    // every generation, so a probe's score has to be able to fall when the
    // thing it was reading stops being represented.
    this.acc = 0.5;
    this.seen = 0;
    // Base rate, so we can tell a genuinely predictive probe from one that has
    // simply learned "this is almost always false".
    this.rate = 0.5;
  }

  predict(h) {
    let z = this.b;
    for (let i = 0; i < this.w.length; i++) z += this.w[i] * h[i];
    this.p = 1 / (1 + Math.exp(-z));
    return this.p;
  }

  learn(h, label) {
    const p = this.predict(h);
    const err = label - p;              // logistic gradient
    for (let i = 0; i < this.w.length; i++) this.w[i] += LR * err * h[i];
    this.b += LR * err;
    const right = (p > 0.5) === (label > 0.5) ? 1 : 0;
    this.acc += (right - this.acc) * 0.01;
    this.rate += (label - this.rate) * 0.005;
    this.seen++;
  }

  // Is this probe actually reading something, or just guessing the base rate?
  //
  // A probe on a fact that is true 90% of the time gets 90% by always saying
  // yes. Scoring against the majority-class baseline is what separates "it
  // knows" from "it noticed the odds".
  get skill() {
    const baseline = Math.max(this.rate, 1 - this.rate);
    return (this.acc - baseline) / Math.max(0.02, 1 - baseline);
  }

  get verdict() {
    if (this.seen < 400) return "learning";
    if (this.skill > 0.45) return "clear";
    if (this.skill > 0.18) return "weak";
    return "absent";
  }
}

export class ProbeSet {
  constructor(nHidden) {
    this.probes = [
      new Probe("fruit in view", nHidden),
      new Probe("water near", nHidden),
      new Probe("tree near", nHidden),
      new Probe("is hungry", nHidden),
      new Probe("is thirsty", nHidden),
      new Probe("heard a word", nHidden),
    ];
  }

  // `truth` is ground truth from the world; the probe never sees it at predict
  // time. That separation is the entire experiment.
  update(hidden, truth) {
    const labels = [truth.fruit, truth.water, truth.tree,
                    truth.hungry, truth.thirsty, truth.heard];
    this.probes.forEach((p, i) => p.learn(hidden, labels[i]));
  }

  read() {
    return this.probes.map((p) => ({
      name: p.name, p: p.p, acc: p.acc, verdict: p.verdict, skill: p.skill,
    }));
  }
}
