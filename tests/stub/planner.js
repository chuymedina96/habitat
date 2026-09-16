// The deliberative layer.
//
// Everything else that talks to the mind server TRANSLATES: it reads state and
// writes prose, and nothing it produces reaches the simulation. This decides.
//
// The split is the point, and it is the same one your own head runs on. A slow,
// expensive, general system picks the goal — "the shelter needs both of us, go
// get Eve" — and a fast, cheap, reflexive one handles the metre-to-metre
// steering. The 32-unit network is still thinking every frame and its opinion is
// still shown; it simply no longer has the wheel on the creature that is being
// planned for.
//
// The honesty claim MOVES rather than disappearing. It used to be "a tiny
// network acts, an LLM describes it." It is now "the LLM deliberates, the tiny
// network is the body." Both are true; the UI has to say which is running, and
// the reflex network's own choice is displayed alongside so you can watch the
// two disagree.

import { ask, mindStatusLine } from "./mindclient.js";
import { logEvent } from "./eventlog.js";

export const GOALS = [
  "eat", "drink", "eat_the_tree",
  // Curiosity as a real choice, not a synonym for wandering.
  "go_look",
  // Manipulation. A branch is light enough to carry alone; a stone is not.
  // Having both means the planner has to weigh "I can do this myself" against
  // "this needs the other one", which a single-verb world never asked of it.
  "get_branch", "carry_to_pile", "drop_it", "push_stone",
  "go_shelter", "approach_human", "follow_other", "wait", "explore",
];

export class Planner {
  /**
   * @param {object} world accessors into the simulation — kept as an injected
   *   object rather than imports so this file has no opinion about how the
   *   garden is built, and can be tested without one.
   */
  constructor(world) {
    this.w = world;
    this.plan = null;          // {goal, target, say, why}
    this.planAt = 0;
    this.lastSig = "";
    this.thinking = false;
    this.status = "";
    this.heardSince = null;    // something you said, not yet planned against
    this.wander = Math.random() * 6.28;
    // What it already tried, and whether it worked.
    //
    // Every call was stateless except for lastGoal, so it could not notice that
    // a plan was not working — it would re-pick follow_other forever without
    // ever registering that the other creature had not come. Three entries is
    // enough to see a repeat, and bounded so a long run costs nothing.
    this.history = [];
    // What the OTHER creature actually said, verbatim.
    //
    // Until now they never exchanged a word. Each emitted 8 concept units into
    // the other's senses and an LLM TRANSLATED that into dialogue for the
    // reader — subtitles over a signal exchange. Neither mind ever received the
    // other's sentence, so nothing could be asked, refused or agreed.
    this.inbox = [];
  }

  /** Something was said to this creature by the HUMAN. Forces a re-plan. */
  heard(said) {
    this.heardSince = said;
    this.lastSig = "";          // whatever it was doing, reconsider now
  }

  /** The other creature said something. Same effect: worth reconsidering. */
  heardFrom(name, said) {
    if (!said) return;
    this.inbox.push({ name, said });
    if (this.inbox.length > 4) this.inbox.shift();
    this.lastSig = "";
  }

  // ── when to think ──────────────────────────────────────────────────
  //
  // Re-planning on a timer alone is both expensive and stupid: it burns money
  // re-deciding an unchanged situation, and it thrashes between goals. A
  // signature of what actually matters gates it, so thinking happens when
  // something changed — a need crossed a threshold, the weather turned, the
  // other creature arrived, you spoke.
  situationSignature(c) {
    const w = this.w;
    const band = (v) => Math.round(v * 4);      // quarters, not noise
    return [
      band(c.hunger), band(c.thirst), band(c.warmth),
      w.raining() ? "wet" : "dry",
      w.stonesPlaced(),
      w.otherDist(c) < 6 ? "near" : "far",
      w.nearestStone(c) ? "stone" : "-",
      w.carrying(c) ? "holding" : "empty",
      w.pileCount(),
      (c.pendingFirsts || []).length ? "NEW" : "-",
      this.heardSince ? "SAID" : "-",
      this.plan?.goal ?? "-",
    ].join("/");
  }

  async think(c) {
    if (this.thinking) return;
    const sig = this.situationSignature(c);
    if (sig === this.lastSig) return;

    const w = this.w;
    const said = this.heardSince;
    this.thinking = true;
    const d = await ask("plan", {
      name: c.name, otherName: w.other(c)?.name ?? "the other one",
      view: w.view(),
      hunger: +c.hunger.toFixed(2), thirst: +c.thirst.toFixed(2),
      warmth: +c.warmth.toFixed(2),
      raining: w.raining(), sheltered: !!c.sheltered,
      stonesPlaced: w.stonesPlaced(), stoneCount: w.stoneCount(),
      stoneDist: w.nearestStone(c) ? `${w.stoneDist(c).toFixed(0)}m` : "none in reach",
      otherDist: `${w.otherDist(c).toFixed(0)}m`,
      otherDoing: w.otherDoing(c),
      // Distances and bearings, not booleans. "food: yes" tells a planner
      // nothing it can act on; "food 4m to the left" is a decision.
      food: w.describeTarget(c, w.nearestFruit(c)),
      water: w.describeTarget(c, w.nearestWater(c)),
      shelterAt: w.describeTarget(c, w.shelter()),
      treeAt: w.describeTarget(c, w.tree()),
      firsts: c.pendingFirsts || [],
      knows: [...(c.seen || [])],
      brokeAlready: !!c.tree,
      carrying: w.carrying(c),
      branch: w.describeTarget(c, w.nearestBranch(c)?.pos ?? null),
      pileCount: w.pileCount(), branchCount: w.branchCount(),
      branchesNeeded: w.branchesNeeded?.() ?? 0,
      // The actual frame from its eye. Encoded once per plan, never per frame.
      image: w.visionImage?.() ?? null,
      humanAt: w.describeTarget(c, w.human()),
      said: said || "",
      lastGoal: this.plan?.goal ?? "",
      recent: this.history.slice(-3),
      fromOther: this.inbox.map((m) => `${m.name}: ${m.said}`),
    }, undefined, c.name);          // its own throttle lane
    this.thinking = false;

    // Only consume what was said once a plan actually came back, so a
    // throttled or failed call does not swallow your instruction.
    if (!d) { this.status = mindStatusLine(); return; }
    if (!d.plan) {
      this.status = d.quota ? "planner quota spent"
                  : d.busy ? "planner busy"
                  : d.error || "planner returned nothing";
      // Only worth a line when it is a real failure — being throttled is the
      // system working, and logging it would drown everything else.
      if (d.quota || d.error) logEvent("error", `planner: ${this.status}`);
      return;
    }
    this.lastSig = sig;
    this.heardSince = null;
    c.pendingFirsts = [];           // consumed; they only happen once

    this.inbox = [];                // answered; do not keep re-reading it
    this.status = "";
    const p = d.plan;
    this.plan = {
      goal: GOALS.includes(p.goal) ? p.goal : "explore",
      target: p.target || "",
      say: p.say || "",
      why: p.why || "",
      // Flagged rather than silently corrected: a planner inventing verbs is
      // something to see, not to paper over.
      invented: GOALS.includes(p.goal) ? null : p.goal,
    };
    this.planAt = performance.now();
    // Record what it chose and the state it chose it in, so next time it can
    // see whether that worked.
    this.history.push({
      goal: this.plan.goal,
      when: `hunger ${c.hunger.toFixed(1)} thirst ${c.thirst.toFixed(1)} `
          + `warmth ${c.warmth.toFixed(1)}`,
    });
    if (this.history.length > 6) this.history.shift();
    // The line that answers "is it actually reasoning, or just reacting?" —
    // the goal, what changed to trigger it, and why it chose that.
    logEvent("plan", `${c.name} → ${this.plan.goal.toUpperCase()}: "${this.plan.say}"`,
             this.plan.why);
    if (this.plan.invented) {
      logEvent("error", `planner invented a goal: "${this.plan.invented}"`,
               "fell back to explore");
    }
    return this.plan;
  }

  // ── acting on the plan ─────────────────────────────────────────────
  //
  // Returns the same {forward, turn, push} a body understands. Steering is
  // deliberately dumb — turn toward the target, walk at it. The intelligence is
  // in choosing the target, and putting any of it here would blur the line the
  // whole design rests on.
  drive(c, dt) {
    const w = this.w;
    const goal = this.plan?.goal ?? "explore";
    let target = null, push = 0;

    let act = null;                       // a one-shot world action, if any

    switch (goal) {
      case "get_branch": {
        const b = w.nearestBranch(c);
        if (c.carrying) { act = "drop"; break; }      // hands full — put it down
        if (!b) break;                                 // none left, wander
        target = b.pos;
        if (b.dist <= w.carryRange()) { act = "pick"; target = null; }
        break;
      }
      case "carry_to_pile":
        if (!c.carrying) { target = w.nearestBranch(c)?.pos ?? null; break; }
        target = w.shelter();
        if (w.dist(c, target) <= w.pileRange()) { act = "drop"; target = null; }
        break;
      case "drop_it":        act = "drop"; break;
      case "eat":            target = w.nearestFruit(c); break;
      case "eat_the_tree":   target = w.tree(); break;      // the forbidden one
      case "go_look":        target = w.curiosity(c); break;
      case "drink":          target = w.nearestWater(c); break;
      case "go_shelter":     target = w.shelter(); break;
      case "approach_human": target = w.human(); break;
      case "follow_other":   target = w.other(c)?.group.position ?? null; break;
      case "push_stone": {
        const st = w.nearestStone(c) || w.anyUnplacedStone();
        if (st) {
          target = st.mesh.position;
          // Push only once actually in reach. Pushing at nothing wastes the
          // decision and, worse, reads on screen as cooperating when it is not.
          if (w.dist(c, target) <= w.pushRange()) { push = 1; target = null; }
        }
        break;
      }
      case "wait":           return { forward: 0, turn: 0, push: 0, act: null };
      default:               break;               // explore
    }

    if (!target) {
      // Wander: a slow drift rather than a random walk, which just vibrates.
      this.wander += (Math.random() - 0.5) * dt * 1.5;
      return { forward: 0.55, turn: Math.sin(this.wander) * 0.5, push, act };
    }

    const g = c.group.position;
    const want = Math.atan2(target.x - g.x, target.z - g.z);
    let diff = want - c.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const d = Math.hypot(target.x - g.x, target.z - g.z);
    // Slow down on arrival instead of circling the thing forever.
    const forward = d < 1.4 ? 0 : Math.max(0.25, Math.min(1, 1 - Math.abs(diff) / 2.2));
    return { forward, turn: -Math.max(-1, Math.min(1, diff * 1.6)), push, act };
  }
}
