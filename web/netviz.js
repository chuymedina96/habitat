// The mind, drawn as a process rather than as three lists of numbers.
//
// The old panel showed inputs, hidden units and outputs in separate columns.
// Everything on screen was true and none of it read as a MIND — you could see
// that numbers were changing, not that a thing was taking in a world and
// deciding something about it.
//
// So: a network diagram with the signal actually flowing through it.
//
// The decision that makes this worth looking at is drawing CONTRIBUTION rather
// than weight. A fat connection with nothing coming down it is not doing
// anything right now; an edge is only interesting when |weight x activation| is
// large, because that is the signal genuinely arriving. Draw weights and you get
// a static wiring diagram that never changes. Draw contributions and you watch
// it think.
//
// Two throttles keep it cheap: inputs are aggregated into 26 bands rather than
// drawn as 768 nodes (which would be 1px each and read as noise), and only the
// strongest edges are stroked — the weak ones are visual mud anyway.

const IN_X = 0.10, HID_X = 0.50, OUT_X = 0.90;
const TOP_INPUT_EDGES = 110;
const TOP_OUTPUT_EDGES = 90;

// Input bands. 768 vision pixels collapse to 8 spatial regions; the rest map
// one-to-one because they are already few and individually meaningful.
export function buildBands(nVision, nNeeds, nWords, nConcepts, nMemory = 0) {
  const bands = [];
  // Four bands per colour channel, kept apart. Averaging red-green together
  // with blue-yellow would mix "is there fruit" with "is there water" into one
  // meaningless number — the exact confusion the two channels exist to undo.
  for (let i = 0; i < 4; i++) bands.push({ label: "", kind: "vision" });
  for (let i = 0; i < 4; i++) bands.push({ label: "", kind: "vision2" });
  bands.push({ label: "hun", kind: "need" });
  bands.push({ label: "thi", kind: "need" });
  bands.push({ label: "enr", kind: "need" });
  for (const w of ["come", "stop", "eat", "foll", "no", "good", "dont"])
    bands.push({ label: w, kind: "word" });
  for (let i = 0; i < nConcepts; i++)
    bands.push({ label: "u" + i, kind: "heard" });
  // Memory, as four bands rather than 32 nodes.
  //
  // These are the previous frame's own hidden activations arriving as inputs, and
  // they are the difference between a reflex and a thought that carries. Drawn as
  // aggregate bands for the same reason vision is: 32 more nodes at this height is
  // a picket fence nobody can read. Four is enough to see the loop breathing.
  if (nMemory > 0) for (let i = 0; i < 4; i++)
    bands.push({ label: i === 0 ? "mem" : "", kind: "memory" });
  return bands;
}

const KIND_COL = {
  vision:  [235, 130, 130],   // red-green channel
  vision2: [120, 190, 235],   // blue-yellow channel
  need:   [235, 150, 110],
  word:   [235, 215, 120],
  heard:  [190, 150, 235],
  // Its own past, coloured apart from everything else, because it is the one
  // input that does not come from the world.
  memory: [130, 220, 200],
};

export class NetViz {
  constructor(canvas, dims) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.d = dims;                         // {nVision,nNeeds,nWords,nConcepts,nHidden,nOut}
    this.bands = buildBands(dims.nVision, dims.nNeeds, dims.nWords,
                            dims.nConcepts, dims.nMemory || 0);
    this.bandVal = new Float32Array(this.bands.length);
    this.pulse = 0;
    // Logical size, in CSS pixels.
    //
    // draw() used to read c.width/c.height, which are the BACKING STORE — fine
    // while those happened to equal the CSS size, and wrong the moment a
    // devicePixelRatio transform is applied, because then every coordinate is
    // scaled twice and most of the diagram lands outside the canvas. The host
    // tells us the logical size instead.
    this.w = canvas.width;
    this.h = canvas.height;
  }

  /** Called by the host after it resizes the canvas. CSS pixels, not device. */
  resize(w, h) {
    this.w = w;
    this.h = h;
  }

  // Collapse the raw input vector into band activations.
  _fillBands(aIn) {
    const { nVision, nNeeds, nWords, nConcepts } = this.d;
    const nMemory = this.d.nMemory || 0;
    // Two channels laid end to end in the input vector; four bands each.
    const per = nVision / 8;
    for (let b = 0; b < 8; b++) {
      let sum = 0;
      for (let i = b * per; i < (b + 1) * per; i++) sum += Math.abs(aIn[i]);
      this.bandVal[b] = Math.min(1, (sum / per) * 3.2);
    }
    let k = 8;
    for (let i = 0; i < nNeeds; i++) this.bandVal[k++] = Math.abs(aIn[nVision + i]);
    for (let i = 0; i < nWords; i++)
      this.bandVal[k++] = Math.abs(aIn[nVision + nNeeds + i]);
    for (let i = 0; i < nConcepts; i++)
      this.bandVal[k++] = Math.abs(aIn[nVision + nNeeds + nWords + i]);
    // Memory, averaged into four bands. Without this the last 32 inputs were
    // simply not drawn — the diagram would have claimed to show the mind while
    // omitting the only input that is not the world.
    if (nMemory > 0) {
      const base = nVision + nNeeds + nWords + nConcepts;
      const per = nMemory / 4;
      for (let b = 0; b < 4; b++) {
        let sum = 0;
        for (let i = 0; i < per; i++) sum += Math.abs(aIn[base + b * per + i]);
        this.bandVal[k++] = Math.min(1, (sum / per) * 1.8);
      }
    }
  }

  draw(brain, dt) {
    const { ctx } = this;
    const W = this.w, H = this.h;
    this.pulse = (this.pulse + dt * 0.9) % 1;
    ctx.clearRect(0, 0, W, H);

    this._fillBands(brain.aIn);
    const { nHidden } = this.d;
    const nOut = brain.aOut.length;

    const bandY = (i) => 14 + (i / (this.bands.length - 1)) * (H - 28);
    const hidY  = (i) => 14 + (i / (nHidden - 1)) * (H - 28);
    const outY  = (i) => 26 + (i / Math.max(1, nOut - 1)) * (H - 52);
    const bx = W * IN_X, hx = W * HID_X, ox = W * OUT_X;

    // ── input -> hidden ────────────────────────────────────────────────
    // Only the strongest contributions. Everything below the cut is a hairline
    // nobody can read and a hundred more strokes per frame.
    const edges = [];
    const { nVision, nNeeds, nWords } = this.d;
    const per = nVision / 8;
    for (let b = 0; b < this.bands.length; b++) {
      const av = this.bandVal[b];
      if (av < 0.03) continue;
      // Representative source index for this band's weights.
      const src = b < 8 ? Math.floor(b * per + per / 2)
                        : nVision + (b - 8);
      for (let j = 0; j < nHidden; j++) {
        const w = brain.w1[src * nHidden + j];
        const contrib = w * av;
        if (Math.abs(contrib) > 0.012) edges.push([b, j, contrib]);
      }
    }
    edges.sort((p, q) => Math.abs(q[2]) - Math.abs(p[2]));
    for (const [b, j, v] of edges.slice(0, TOP_INPUT_EDGES)) {
      const m = Math.min(1, Math.abs(v) * 9);
      const col = KIND_COL[this.bands[b].kind];
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${0.06 + m * 0.42})`;
      ctx.lineWidth = 0.4 + m * 1.3;
      ctx.beginPath();
      ctx.moveTo(bx, bandY(b));
      ctx.bezierCurveTo((bx + hx) / 2, bandY(b), (bx + hx) / 2, hidY(j), hx, hidY(j));
      ctx.stroke();
    }

    // ── hidden -> output ───────────────────────────────────────────────
    const oEdges = [];
    for (let j = 0; j < nHidden; j++) {
      const h = brain.aHid[j];
      if (Math.abs(h) < 0.05) continue;
      for (let k = 0; k < nOut; k++) {
        const contrib = brain.w2[j * nOut + k] * h;
        if (Math.abs(contrib) > 0.015) oEdges.push([j, k, contrib]);
      }
    }
    oEdges.sort((p, q) => Math.abs(q[2]) - Math.abs(p[2]));
    for (const [j, k, v] of oEdges.slice(0, TOP_OUTPUT_EDGES)) {
      const m = Math.min(1, Math.abs(v) * 5);
      ctx.strokeStyle = v >= 0
        ? `rgba(120,220,150,${0.06 + m * 0.5})`
        : `rgba(226,110,100,${0.06 + m * 0.5})`;
      ctx.lineWidth = 0.4 + m * 1.6;
      ctx.beginPath();
      ctx.moveTo(hx, hidY(j));
      ctx.bezierCurveTo((hx + ox) / 2, hidY(j), (hx + ox) / 2, outY(k), ox, outY(k));
      ctx.stroke();
    }

    // ── nodes ──────────────────────────────────────────────────────────
    for (let b = 0; b < this.bands.length; b++) {
      const v = this.bandVal[b], col = KIND_COL[this.bands[b].kind];
      ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${0.22 + v * 0.78})`;
      ctx.beginPath();
      ctx.arc(bx, bandY(b), 2 + v * 2.6, 0, 6.284);
      ctx.fill();
      if (this.bands[b].label && v > 0.12) {
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.8)`;
        ctx.font = "8px -apple-system,Helvetica,sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(this.bands[b].label, bx - 7, bandY(b) + 3);
      }
    }
    for (let j = 0; j < nHidden; j++) {
      const h = brain.aHid[j], m = Math.min(1, Math.abs(h));
      ctx.fillStyle = h >= 0
        ? `rgba(${40 + 90 * m},${70 + 170 * m},${55 + 90 * m},${0.3 + m * 0.7})`
        : `rgba(${70 + 170 * m},${45 + 50 * m},${45 + 60 * m},${0.3 + m * 0.7})`;
      ctx.beginPath();
      ctx.arc(hx, hidY(j), 2.2 + m * 3.4, 0, 6.284);
      ctx.fill();
    }
    const names = ["fwd", "turn", "eat"];
    for (let k = 0; k < nOut; k++) {
      const o = brain.aOut[k], m = Math.min(1, Math.abs(o));
      const isAction = k < 3;
      ctx.fillStyle = isAction
        ? (o >= 0 ? `rgba(130,225,160,${0.3 + m * 0.7})`
                  : `rgba(230,120,110,${0.3 + m * 0.7})`)
        : `rgba(190,150,235,${0.25 + m * 0.75})`;
      ctx.beginPath();
      ctx.arc(ox, outY(k), 2.6 + m * 3.6, 0, 6.284);
      ctx.fill();
      ctx.fillStyle = "rgba(150,170,158,0.85)";
      ctx.font = "8.5px -apple-system,Helvetica,sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(isAction ? names[k] : "u" + (k - 3), ox + 8, outY(k) + 3);
    }

    // A travelling highlight, left to right. It carries no data — it exists
    // because a still diagram of a live process does not read as live, and one
    // moving thing is enough to say "this is flowing".
    const px = bx + (hx - bx) * this.pulse;
    const grad = ctx.createLinearGradient(px - 22, 0, px + 22, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.055)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(px - 22, 0, 44, H);

    ctx.fillStyle = "rgba(110,128,116,0.9)";
    ctx.font = "8.5px -apple-system,Helvetica,sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WHAT IT SENSES", bx + 6, H - 2);
    ctx.fillText("THINKING", hx, H - 2);
    ctx.fillText("WHAT IT DOES", ox - 10, H - 2);
  }
}
