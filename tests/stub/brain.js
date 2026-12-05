// A brain in the browser.
//
// The spec (SPEC_SHEET_3D §3) puts the networks in Python behind a WebSocket,
// and that is still the plan — numpy is where the evolution code stays
// readable. But the voice feature is only meaningful if you can SEE your words
// move the activations, and that needs a brain running now, not after a
// transport layer.
//
// So this is a faithful port of habitat/brain.py: same shape, same tanh, same
// mutation. When M3 lands, Python takes over and this becomes the offline
// fallback.

export const WORDS = ["come", "stop", "eat", "follow", "no", "good", "dont"];

export class Brain {
  constructor(nIn, nHid, nOut) {
    this.shape = [nIn, nHid, nOut];
    // Xavier-ish. Too large and every unit saturates at ±1 on frame one, so the
    // creature twitches identically forever and reads as broken rather than
    // untrained.
    const s1 = Math.sqrt(1 / nIn), s2 = Math.sqrt(1 / nHid);
    this.w1 = Float32Array.from({ length: nIn * nHid }, () => gauss() * s1);
    this.b1 = new Float32Array(nHid);
    this.w2 = Float32Array.from({ length: nHid * nOut }, () => gauss() * s2);
    this.b2 = new Float32Array(nOut);
    this.aIn = new Float32Array(nIn);
    this.aHid = new Float32Array(nHid);
    this.aOut = new Float32Array(nOut);
    // Eligibility traces: a decaying memory of what was recently active.
    //
    // Reward here arrives SECONDS after the behaviour it is judging — you say
    // "come", the creature walks for four seconds, and only then does the world
    // decide. reinforce() used the activations present at that moment, which
    // are not the ones that produced the walking. It was rewarding whatever the
    // network happened to be doing when the verdict landed, so the lesson never
    // attached to the decision and learning did not stick.
    //
    // A trace fixes exactly that: every step it decays and accumulates the
    // current activation, so a weight that was busy two seconds ago still
    // carries some claim on the outcome. This is the standard answer to delayed
    // credit assignment, and it is why an animal can learn from a treat that
    // arrives after the trick.
    this.eIn = new Float32Array(nIn);
    this.eHid = new Float32Array(nHid);
    this.eOut = new Float32Array(nOut);
  }

  think(senses) {
    const [nIn, nHid, nOut] = this.shape;
    this.aIn.set(senses.subarray ? senses.subarray(0, nIn) : senses);
    for (let j = 0; j < nHid; j++) {
      let s = this.b1[j];
      for (let i = 0; i < nIn; i++) s += this.aIn[i] * this.w1[i * nHid + j];
      this.aHid[j] = Math.tanh(s);
    }
    for (let k = 0; k < nOut; k++) {
      let s = this.b2[k];
      for (let j = 0; j < nHid; j++) s += this.aHid[j] * this.w2[j * nOut + k];
      this.aOut[k] = Math.tanh(s);
    }
    this.trace();
    return this.aOut;
  }

  // ~2.5s half-life at 30 ticks/second, chosen to span the obedience window:
  // shorter and the trace is empty by the time the world judges, longer and it
  // smears credit across behaviour that had nothing to do with the command.
  trace(decay = 0.985) {
    const [nIn, nHid, nOut] = this.shape;
    for (let i = 0; i < nIn; i++) this.eIn[i] = this.eIn[i] * decay + this.aIn[i];
    for (let j = 0; j < nHid; j++) this.eHid[j] = this.eHid[j] * decay + this.aHid[j];
    for (let k = 0; k < nOut; k++) this.eOut[k] = this.eOut[k] * decay + this.aOut[k];
  }

  // Wipe the memory of what led here. Called when a new command opens, so one
  // verdict cannot be paid out of the behaviour that preceded it.
  clearTrace() {
    this.eIn.fill(0); this.eHid.fill(0); this.eOut.fill(0);
  }

  // Reinforcement, not backprop.
  //
  // A proper gradient needs a differentiable objective, and "the human said
  // good" is not one — it arrives seconds after the action, with no target to
  // compare against. So `good` nudges the weights that were ACTIVE toward what
  // was just done, and `no` nudges them away. Crude, closer to dog training
  // than to learning, and honest about being exactly that.
  // lr 0.05 drove an output from -0.28 to -1.000 in thirty nudges — straight
  // to the rail, where tanh has no gradient left and nothing can move it back.
  // 0.004 plus a weight clamp keeps reinforcement a nudge rather than a shove.
  reinforce(sign, lr = 0.004, useTrace = true) {
    const [nIn, nHid, nOut] = this.shape;
    // Traces are sums over many steps, so they are far larger than a single
    // activation. Normalising by the largest keeps the step size comparable to
    // the instantaneous case — without this the same lr becomes a shove and
    // drives tanh straight to the rail, which is the failure lr 0.004 was
    // chosen to avoid in the first place.
    const hSrc = useTrace ? this.eHid : this.aHid;
    const iSrc = useTrace ? this.eIn : this.aIn;
    const oSrc = useTrace ? this.eOut : this.aOut;
    let scale = 1;
    if (useTrace) {
      let peak = 0;
      for (let j = 0; j < nHid; j++) peak = Math.max(peak, Math.abs(hSrc[j]));
      if (peak < 1e-4) return;               // nothing was active; nothing to teach
      scale = 1 / peak;
    }
    for (let j = 0; j < nHid; j++) {
      const h = hSrc[j] * scale;
      if (Math.abs(h) < 0.05) continue;      // idle units learn nothing
      for (let k = 0; k < nOut; k++) {
        const w = this.w2[j * nOut + k] + sign * lr * h * oSrc[k] * scale;
        this.w2[j * nOut + k] = Math.max(-2, Math.min(2, w));
      }
      for (let i = 0; i < nIn; i++) {
        const x = iSrc[i] * scale;
        if (Math.abs(x) > 0.02) {
          const w = this.w1[i * nHid + j] + sign * lr * 0.35 * x * h;
          this.w1[i * nHid + j] = Math.max(-2, Math.min(2, w));
        }
      }
    }
  }

  // Learning from a teacher, which this network has never had.
  //
  // Everything else here is reinforcement and selection: "that was good", or
  // "you outlived the other one". Neither carries a TARGET, so neither can say
  // what the right answer was — only whether the wrong one felt bad.
  //
  // A planner decision does carry a target. GPT picked forward 0.8, turn -0.2;
  // the network wanted forward 0.3, turn +0.4. That difference is an error
  // signal with a direction, and an error with a direction can be
  // backpropagated. This is the textbook two-layer gradient step, ~15 lines,
  // and it is the only place in this project where the network is told what it
  // should have done.
  //
  // `mask` says which outputs have a teacher. The concept units have none —
  // nothing knows what they SHOULD be, which is exactly why they are left to
  // evolve and be measured afterwards rather than trained.
  learn(target, mask, lr = 0.02) {
    const [nIn, nHid, nOut] = this.shape;
    const dOut = new Float32Array(nOut);
    let loss = 0;
    for (let k = 0; k < nOut; k++) {
      if (!mask[k]) continue;
      const err = target[k] - this.aOut[k];
      loss += err * err;
      // tanh'(x) = 1 - tanh(x)^2, and aOut already holds tanh(x).
      dOut[k] = err * (1 - this.aOut[k] * this.aOut[k]);
    }

    const dHid = new Float32Array(nHid);
    for (let j = 0; j < nHid; j++) {
      let acc = 0;
      for (let k = 0; k < nOut; k++) {
        if (!mask[k]) continue;
        acc += dOut[k] * this.w2[j * nOut + k];
        const w = this.w2[j * nOut + k] + lr * dOut[k] * this.aHid[j];
        this.w2[j * nOut + k] = Math.max(-2, Math.min(2, w));
      }
      dHid[j] = acc * (1 - this.aHid[j] * this.aHid[j]);
      this.b1[j] = Math.max(-2, Math.min(2, this.b1[j] + lr * dHid[j]));
    }
    for (let k = 0; k < nOut; k++) {
      if (!mask[k]) continue;
      this.b2[k] = Math.max(-2, Math.min(2, this.b2[k] + lr * dOut[k]));
    }

    // The input layer is 883 wide and most of it is near-zero pixels, so this
    // is the expensive half. Skipping inputs that carry nothing costs one
    // comparison and saves most of 28,256 multiply-adds per step.
    for (let i = 0; i < nIn; i++) {
      const x = this.aIn[i];
      if (Math.abs(x) < 0.02) continue;
      const row = i * nHid;
      for (let j = 0; j < nHid; j++) {
        const w = this.w1[row + j] + lr * dHid[j] * x;
        this.w1[row + j] = Math.max(-2, Math.min(2, w));
      }
    }
    return loss;
  }

  mutate(rate = 0.10, scale = 0.22) {
    for (const w of [this.w1, this.b1, this.w2, this.b2]) {
      for (let i = 0; i < w.length; i++) if (Math.random() < rate) w[i] += gauss() * scale;
    }
    return this;
  }

  clone() {
    const b = new Brain(...this.shape);
    b.w1.set(this.w1); b.b1.set(this.b1); b.w2.set(this.w2); b.b2.set(this.b2);
    return b;
  }
}

function gauss() {
  // Box-Muller. Math.random() is uniform, and uniform weights give a very
  // different starting network than normal ones.
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
