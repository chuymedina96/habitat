// The parts of the dashboard that are arithmetic rather than drawing.
//
// Extracted so they can be tested. Everything in dashboard.html either touches the
// DOM or produces SVG strings, neither of which is worth asserting on — but these
// two decide whether the charts are CORRECT, and both are easy to get wrong in ways
// that look fine on screen.
//
// `Slots` in particular enforces a rule rather than a preference. Colour must follow
// the entity and never its row: a reader who learned "the 915 run is blue" is misled
// if deselecting some other run repaints it. The usual implementation — colour by
// array index after filtering — breaks exactly that, silently, and only when more
// than one series is on screen.

/** Fixed categorical order, validated against the dashboard's own surface. */
export const MAX_COMPARE = 3;

export class Slots {
  /**
   * A colour index per selected entity, claimed on select and released on
   * deselect. Never reassigned by position.
   */
  constructor(max = MAX_COMPARE) {
    this.max = max;
    this.map = new Map();
  }

  has(id) { return this.map.has(id); }
  get size() { return this.map.size; }
  indexOf(id) { return this.map.get(id); }
  ids() { return [...this.map.keys()]; }
  full() { return this.map.size >= this.max; }

  /** Claim the lowest free slot. Returns false when at the cap. */
  claim(id) {
    if (this.map.has(id)) return true;
    if (this.full()) return false;
    const taken = new Set(this.map.values());
    for (let i = 0; i < this.max; i++) {
      if (!taken.has(i)) { this.map.set(id, i); return true; }
    }
    return false;
  }

  release(id) { return this.map.delete(id); }

  /** Select if absent, deselect if present. Returns what happened. */
  toggle(id) {
    if (this.map.has(id)) { this.map.delete(id); return "released"; }
    return this.claim(id) ? "claimed" : "full";
  }
}

/**
 * Axis ticks at readable intervals.
 *
 * 1 / 2 / 2.5 / 5 / 10 times a power of ten, which is the set people read without
 * having to do arithmetic. Guarded at both ends because a degenerate range — one
 * data point, or a series that never changes — is the normal state of a run that
 * has just started, and an unguarded loop there either returns nothing or does not
 * terminate.
 */
export function niceTicks(a, b, n) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(b > a) || !(n > 0)) return [a];
  const raw = (b - a) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)
            || mag * 10;
  const out = [];
  for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) {
    out.push(+v.toFixed(10));
    if (out.length > 40) break;          // never unbounded, whatever the inputs
  }
  return out;
}

/**
 * own − voice, per generation.
 *
 * Both are condition-drift where LOWER is better, so the subtraction has to run
 * this way round: a positive result means the voice's instructions cost the creature
 * less than its own choices did. The other order would put "listening helped" below
 * the zero line and invert the only reading the chart has.
 */
export function voicePoints(rows) {
  return (rows || [])
    .filter((v) => v && v.voice_rate != null && v.own_rate != null)
    .map((v) => ({ x: v.generation, y: v.own_rate - v.voice_rate }));
}

/** Shelter completion as a share of what is required, so both fit one axis. */
export function shelterPoints(rows, field, needed) {
  return (rows || []).map((r) => ({
    x: r.generation, y: Math.min(1, (r[field] || 0) / needed),
  }));
}
