// The run, recorded.
//
// The shelter got built and there was no way to answer the only question worth
// asking afterwards: WHEN did that become possible? Nothing kept a history.
// localStorage held the champion's weights plus a single best score, the event log
// held a few hundred lines in memory and vanished on reload, and the agreement
// number on screen was an instantaneous reading with no past. So "they learned"
// was an impression rather than a measurement — which is the one thing this
// project is built to avoid.
//
// This keeps a row per generation and a row per milestone, persisted, bounded, and
// exportable as CSV. It is deliberately small: a dozen numbers a generation, at
// 150 seconds a generation, is a few hundred rows a day.
//
// The honesty rule applies to the analysis as much as the data. `learningOnset`
// does not decide that learning happened — it states the first generation after
// which imitation rose and STAYED risen, and reports null when no such point
// exists. A rising line is a fact; calling it learning is an interpretation, and
// the interface has to keep those apart.

const KEY = "eden.record.v1";
const MAX_GENS = 600;          // ~25 hours at 150s a generation
const MAX_MARKS = 200;

export class Recorder {
  constructor() {
    this.gens = [];
    this.marks = [];
    this.startedAt = Date.now();
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved) {
        this.gens = saved.gens || [];
        this.marks = saved.marks || [];
        this.startedAt = saved.startedAt || Date.now();
      }
    } catch { /* private mode, or corrupt — start fresh rather than throw */ }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        gens: this.gens, marks: this.marks, startedAt: this.startedAt,
      }));
    } catch { /* quota or private mode; the in-memory record still works */ }
  }

  /**
   * One row, at the end of a generation.
   *
   * Everything here is read from the simulation rather than passed an opinion
   * about it — agreement is the measured mean, stones is a count of placed
   * stones, and `planned` records which regime produced the row, because a
   * fitness from a planned generation and one from a reflex generation are not
   * the same quantity and must never be plotted on one line.
   */
  generation(row) {
    this.gens.push({
      g: row.gen,
      t: Math.round((Date.now() - this.startedAt) / 1000),   // seconds into the run
      ag: row.agreement == null ? null : +row.agreement.toFixed(4),
      best: row.bestAgree == null ? null : +row.bestAgree.toFixed(4),
      fit: Math.round(row.fitness || 0),
      bf: Math.round(row.bestFitness || 0),
      st: row.stones || 0,
      br: row.branches || 0,
      done: row.shelterDone ? 1 : 0,
      tau: row.taught || 0,
      planned: row.planned ? 1 : 0,
    });
    while (this.gens.length > MAX_GENS) this.gens.shift();
    this.save();
  }

  /**
   * Something happened that only happens once, or rarely.
   *
   * The generation and the agreement AT THAT MOMENT are the point. "The shelter
   * was finished" is an anecdote; "the shelter was finished at generation 14, when
   * imitation was 0.63, 41 minutes in" is a data point you can argue with.
   */
  milestone(kind, detail, ctx = {}) {
    // First occurrences are the interesting ones and repeats drown them, so a
    // repeated kind is counted rather than appended.
    const prior = this.marks.find((m) => m.kind === kind);
    if (prior) { prior.n = (prior.n || 1) + 1; this.save(); return false; }
    this.marks.push({
      kind, detail,
      g: ctx.gen ?? null,
      t: Math.round((Date.now() - this.startedAt) / 1000),
      ag: ctx.agreement == null ? null : +ctx.agreement.toFixed(4),
      n: 1,
    });
    while (this.marks.length > MAX_MARKS) this.marks.shift();
    this._marksDirty = true;
    this.save();
    return true;           // it was the first time
  }

  /**
   * The first generation after which imitation rose and stayed risen.
   *
   * Not "when learning started" — that is a claim. This is a defined statistic:
   * the earliest index where the mean of everything after it exceeds the mean of
   * everything before it by more than `margin`, with enough rows on both sides for
   * the comparison to mean anything. Returns null when no such point exists, and
   * null is a real answer: it means the line is flat and nothing here has
   * demonstrated learning yet.
   */
  learningOnset(margin = 0.04, minSide = 5) {
    const xs = this.gens.filter((r) => r.ag != null);
    if (xs.length < minSide * 2) return null;
    const mean = (a) => a.reduce((n, r) => n + r.ag, 0) / a.length;

    // Anchored to a baseline, not a moving split.
    //
    // Two wrong versions came before this one, and both were wrong in a way that
    // produced a confident number. Taking the LARGEST lift reported the steepest
    // part of a climb rather than where it began. Taking the earliest qualifying
    // SPLIT was worse: with a flat start and a later rise, an early split has the
    // whole rise sitting in its "after" window, so it announced an onset several
    // generations before anything actually changed.
    //
    // What the question wants is the first generation that got clearly better than
    // where it started AND did not fall back. So: fix a baseline from the opening
    // rows, then find the first row above it by `margin` whose remainder STAYS up.
    // Both conditions are needed — one good generation is noise, and a series that
    // spikes and returns has not learned anything.
    const base = mean(xs.slice(0, minSide));
    for (let i = minSide; i < xs.length - 2; i++) {
      if (xs[i].ag <= base + margin) continue;
      const rest = xs.slice(i);
      const held = rest.filter((r) => r.ag > base + margin * 0.5).length / rest.length;
      if (mean(rest) > base + margin * 0.75 && held > 0.7) {
        return { at: xs[i].g, t: xs[i].t, before: base, after: mean(rest),
                 lift: mean(rest) - base };
      }
    }
    return null;
  }

  /** Recent direction of imitation: +1 rising, -1 falling, 0 flat, null unknown. */
  trend(window = 8) {
    const xs = this.gens.filter((r) => r.ag != null).slice(-window * 2);
    if (xs.length < window) return null;
    const half = Math.floor(xs.length / 2);
    const mean = (a) => a.reduce((n, r) => n + r.ag, 0) / a.length;
    const d = mean(xs.slice(half)) - mean(xs.slice(0, half));
    return { dir: d > 0.015 ? 1 : d < -0.015 ? -1 : 0, delta: d };
  }

  /** Everything, as CSV. The format anything else can read. */
  asCSV() {
    const head = "generation,seconds,agreement,best_agreement,fitness," +
                 "best_fitness,stones,branches,shelter_done,lessons,planner_on";
    const rows = this.gens.map((r) => [r.g, r.t, r.ag ?? "", r.best ?? "",
      r.fit, r.bf, r.st, r.br, r.done, r.tau, r.planned].join(","));
    const marks = this.marks.map((m) =>
      `# ${m.kind} @ gen ${m.g}, ${m.t}s, agreement ${m.ag ?? "n/a"}` +
      (m.n > 1 ? ` (x${m.n})` : "") + (m.detail ? ` — ${m.detail}` : ""));
    const onset = this.learningOnset();
    return [
      `# habitat run, started ${new Date(this.startedAt).toISOString()}`,
      `# ${this.gens.length} generations recorded`,
      onset
        ? `# imitation rose and stayed risen from generation ${onset.at} ` +
          `(${(onset.before * 100).toFixed(1)}% before, ${(onset.after * 100).toFixed(1)}% after)`
        : "# no sustained rise in imitation detected yet",
      ...marks, "", head, ...rows,
    ].join("\n");
  }

  /** Two or three lines for the HUD. */
  summary() {
    if (!this.gens.length) return "nothing recorded yet";
    const last = this.gens[this.gens.length - 1];
    const onset = this.learningOnset();
    const tr = this.trend();
    const mins = Math.round(last.t / 60);
    const L = [`${this.gens.length} generations recorded · ${mins} min of run`];
    if (last.ag != null) {
      L.push(`imitation now ${(last.ag * 100).toFixed(1)}%`
        + (last.best != null ? ` · best ever ${(last.best * 100).toFixed(1)}%` : "")
        + (tr ? `  ${tr.dir > 0 ? "↑ rising" : tr.dir < 0 ? "↓ falling" : "→ flat"}` : ""));
    }
    L.push(onset
      ? `rose and stayed risen from gen ${onset.at}: `
        + `${(onset.before * 100).toFixed(0)}% → ${(onset.after * 100).toFixed(0)}%`
      : "no sustained rise yet — this is a result, not a gap");
    const first = this.marks.filter((m) => m.g != null).slice(0, 4);
    for (const m of first) {
      L.push(`${m.kind}: gen ${m.g}, ${Math.round(m.t / 60)} min in`
        + (m.ag != null ? `, imitation ${(m.ag * 100).toFixed(0)}%` : ""));
    }
    return L.join("\n");
  }

  clear() {
    this.gens = []; this.marks = []; this.startedAt = Date.now();
    this.sentUpTo = 0;
    try { localStorage.removeItem(KEY); } catch {}
  }

  // ── up to the database ────────────────────────────────────────────────
  //
  // localStorage answers "how is this run going". It cannot answer the question
  // actually wanted — "did memory help?" — because that is a comparison BETWEEN
  // runs, and a store that only knows about the current one cannot make it. So the
  // rows go to the server as well, where they outlive the tab.
  //
  // Fire-and-forget on purpose. Recording is bookkeeping and the garden is the
  // product: a slow or broken database must never stall a frame, and a failed sync
  // is retried on the next generation rather than handled. Nothing here is awaited
  // by anything that matters.

  /** A stable id for this run, so a reload continues it rather than forking it. */
  runId() {
    if (this._run) return this._run;
    try {
      let id = sessionStorage.getItem("eden.run");
      if (!id) {
        // Date-prefixed so a list of runs sorts and reads chronologically without
        // needing to join anything.
        id = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
           + "-" + Math.random().toString(36).slice(2, 7);
        sessionStorage.setItem("eden.run", id);
      }
      this._run = id;
    } catch {
      this._run = "session-" + Math.random().toString(36).slice(2, 9);
    }
    return this._run;
  }

  /** Begin a new run — an explicit "start over", not a reload. */
  newRun() {
    this._run = null;
    this.sentUpTo = 0;
    try { sessionStorage.removeItem("eden.run"); } catch {}
    return this.runId();
  }

  /**
   * Send what has not been sent.
   *
   * Only the tail, tracked by index, because resending 600 rows every generation
   * is waste — but the server is idempotent per (run, generation), so a lost
   * response costs a duplicate send and never a duplicate row. That asymmetry is
   * what lets this be careless about failure.
   */
  async sync(meta = {}, voice = [], creatures = []) {
    const gens = this.gens.slice(this.sentUpTo || 0);
    if (!gens.length && !voice.length && !this._marksDirty) return null;
    const upTo = this.gens.length;
    try {
      const r = await fetch(new URL("/record", location.href), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          run: this.runId(),
          meta: { ...meta, shape: meta.shape || "", version: VERSION },
          gens,
          // Milestones are few and each is a single row keyed by kind, so sending
          // all of them is cheaper than tracking which are new.
          marks: this.marks,
          voice,
          // Every creature ever born in this run. Sent whole rather than as a tail:
          // it is at most a few dozen rows and the server is idempotent per id, so
          // tracking which are new would be more code for no saving.
          creatures,
        }),
      });
      const d = await r.json();
      if (d && d.stored) {
        this.sentUpTo = upTo;
        this._marksDirty = false;
        this.dbError = "";
      } else {
        this.dbError = (d && d.error) || "not stored";
      }
      return d;
    } catch (e) {
      this.dbError = String(e?.message || e).slice(0, 80);
      return null;
    }
  }
}

// Bumped when the meaning of a recorded column changes, so a report can tell rows
// from different versions of this file apart instead of averaging across them.
const VERSION = "memory-1";
