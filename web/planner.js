// The deliberative layer.
//
// Everything else that talks to the mind server TRANSLATES: it reads state and
// writes prose, and nothing it produces reaches the simulation. This decides.
//
// The split is the point, and it is the same one your own head runs on. A slow,
// expensive, general system picks the goal — "the shelter needs both of us, go
// get Nova" — and a fast, cheap, reflexive one handles the metre-to-metre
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
  // Care. A child cannot feed itself, so this is the only way one grows — and it
  // costs the adult its own reserves, which is what makes it a decision rather
  // than a formality.
  "feed_child",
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

    // ── what actually happened ────────────────────────────────────────
    //
    // `history` recorded what it TRIED and never what came of it, so the
    // creature could not learn a single thing at this level. It could see "I
    // chose follow_other three times" and never "and the other one never came."
    // Every lesson available to it was therefore about repetition, not about
    // consequence — which is the difference between a habit and a mind.
    //
    // So each plan is judged when it ends, against a snapshot taken when it
    // began, using world state rather than the model's opinion of itself. A
    // model asked "did that work?" will tell you a story. `pileCount` before
    // and after will not.
    this.before = null;        // snapshot at the moment the current plan began
    this.startedAt = 0;
    this.learned = new Map();  // goal -> {tried, worked}

    // ── whether listening to the voice is worth it ─────────────────────
    //
    // This is the experiment. A human speaks and the creature obeys because the
    // prompt tells it to — which makes your authority an assumption rather than
    // something you earned, and makes the whole exchange unfalsifiable. If it
    // always obeys, its obedience tells you nothing.
    //
    // So both are measured, in the same units, and the creature is shown both:
    // how fast its condition worsened while doing what the voice asked, and how
    // fast it worsened while doing what it chose for itself. Distress rises on
    // its own — hunger grows whatever anybody does — so an absolute number
    // would be meaningless and only the COMPARISON says anything.
    //
    // That makes influence earnable and losable. Give it good instructions and
    // the numbers say listening beats thinking; waste its time and they say the
    // opposite, and it has grounds to ignore you. Neither outcome is written in
    // by me, which is the only reason the result is worth having.
    this.ledger = { voice: { secs: 0, drift: 0, n: 0 },
                    own:   { secs: 0, drift: 0, n: 0 } };
    this.fromVoice = false;    // was the current plan taken at your request?
  }

  /**
   * How badly off it is, in one number. Lower is better.
   *
   * Summed rather than weighted because there is no principled exchange rate
   * between hunger and cold, and inventing one would bury a judgement of mine
   * inside a measurement.
   */
  static distress(s) {
    return s.hunger + s.thirst + (1 - s.warmth);
  }

  /** World state worth comparing against later. Cheap; taken once per plan. */
  snapshot(c) {
    const w = this.w;
    return {
      hunger: c.hunger, thirst: c.thirst, warmth: c.warmth,
      eaten: c.eaten || 0, carrying: !!w.carrying(c),
      pile: w.pileCount(), stones: w.stonesPlaced(),
      otherDist: w.otherDist(c), sheltered: !!c.sheltered,
      known: c.seen ? c.seen.size : 0,
      // Meals this creature has handed out. The outcome of feed_child is a fact
      // about a child, so the snapshot has to carry it.
      fedMeals: c.fed || 0,
    };
  }

  /**
   * Did the plan that just ended achieve the thing it was for?
   *
   * Per-goal, because "worked" means something different for each one, and a
   * single generic test would be wrong for all of them. Returns null when there
   * is nothing to judge — `explore` and `wait` cannot fail, and scoring them
   * would pad the record with successes that mean nothing.
   */
  static judge(goal, a, b) {
    switch (goal) {
      case "eat":          return b.eaten > a.eaten || b.hunger < a.hunger - 0.05;
      case "eat_the_tree": return b.hunger < a.hunger - 0.3;
      case "drink":        return b.thirst < a.thirst - 0.05;
      case "get_branch":   return b.carrying && !a.carrying;
      case "carry_to_pile": return b.pile > a.pile;
      case "drop_it":      return !b.carrying;
      case "push_stone":   return b.stones > a.stones;
      case "go_shelter":   return b.sheltered;
      case "follow_other": return b.otherDist < a.otherDist - 2;
      case "go_look":      return b.known > a.known;
      // Did the child actually get fed? Measured on the child's meal count, not on
      // whether the adult walked in the right direction.
      case "feed_child":   return b.fedMeals > a.fedMeals;
      default:             return null;          // explore, wait — unfalsifiable
    }
  }

  /**
   * Close the books on the plan that is ending.
   *
   * Two separate records come out of one observation, which is why they live in
   * one function: whether the GOAL was achieved (what it can learn about the
   * world) and how its condition moved (what it can learn about the voice).
   */
  settle(c) {
    if (!this.before || !this.plan) return;
    const after = this.snapshot(c);
    const secs = Math.max(0.5, (performance.now() - this.startedAt) / 1000);

    const ok = Planner.judge(this.plan.goal, this.before, after);
    if (ok !== null) {
      const rec = this.learned.get(this.plan.goal) || { tried: 0, worked: 0 };
      rec.tried++;
      if (ok) rec.worked++;
      this.learned.set(this.plan.goal, rec);
    }

    // Condition drift per second, bucketed by who chose this. The comparison is
    // only fair because both buckets are measured the same way over the same
    // kind of interval.
    const book = this.ledger[this.fromVoice ? "voice" : "own"];
    book.secs += secs;
    book.drift += Planner.distress(after) - Planner.distress(this.before);
    book.n++;
  }

  /**
   * What it has learned, as sentences a planner can act on.
   *
   * Phrased as counts rather than as advice. "follow_other: tried 4, worked 0"
   * lets it draw the conclusion; "stop choosing follow_other" would be me
   * drawing the conclusion and calling it the creature's.
   */
  lessons() {
    const out = [];
    for (const [goal, r] of this.learned) {
      if (r.tried < 2) continue;              // once is not a pattern
      out.push(`${goal}: worked ${r.worked} of ${r.tried} times`);
    }
    return out;
  }

  /**
   * The voice's track record, or null while there is not enough to compare.
   *
   * Both buckets need entries. Reporting one without the other invites exactly
   * the unfounded conclusion this whole mechanism exists to avoid.
   */
  voiceRecord() {
    const { voice, own } = this.ledger;
    if (voice.n < 2 || own.n < 2) return null;
    const rate = (b) => b.drift / b.secs;
    return { voice: rate(voice), own: rate(own), n: voice.n };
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
      // A partner arriving at the shared stone is the single most decision-
      // changing event in this world, and the signature did not notice it — so
      // the answer could be up to nine seconds stale, which for a simultaneous
      // act is the same as never.
      w.coop?.(c)?.theyAreThere ? "HELP" : "alone",
      // A child that needs feeding changes what is worth doing, and a signature
      // that ignores it would leave the answer up to nine seconds stale — long
      // enough for the child to have starved.
      w.hungryChild?.(c) ? "BABY" : "-",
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
      // Whether the other one is AT the stone that matters, this instant. Without
      // this the planner was asked to coordinate a simultaneous act while being
      // told only how far away its partner was in general — it could intend to
      // cooperate and never learn whether cooperation was currently possible.
      coop: w.coop?.(c) ?? null,
      child: w.hungryChild?.(c) ?? null,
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
      // Measured outcomes, not the model's recollection of them.
      lessons: this.lessons(),
      voiceRecord: this.voiceRecord(),
      // The conversation with you so far, so "why did you do that?" refers to
      // something. Without it every exchange started from nothing and the
      // creature could not be asked a follow-up, held to what it had just
      // promised, or corrected — which is most of what talking to something is.
      chat: this.transcript(c, said),
    // Being spoken to gets its own throttle lane. The plan lane allows one call
    // per nine seconds, and this plan is now the creature's spoken answer — on
    // the shared lane, anything said shortly after a routine re-plan would sit in
    // silence for up to nine seconds, which reads as not being heard.
    }, undefined, said ? `${c.name}:voice` : c.name);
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
      // A busy upstream is retried on the next frame, but quota and errors will
      // not clear on their own, and you are waiting on an answer. Say so rather
      // than leaving "…" up forever.
      if (said && (d.quota || d.error)) this.w.unanswered?.(c, said, this.status);
      return;
    }
    // Judge the plan that is ending BEFORE it is overwritten — this is the only
    // moment both the old plan and the current world exist together.
    this.settle(c);

    // Something said WHILE this call was in flight has not been answered — this
    // plan was made without it. Clearing it here silently dropped the second of
    // two quick sentences; leaving the signature stale makes it think again.
    const newer = this.heardSince !== said;
    this.lastSig = newer ? "" : sig;
    if (!newer) this.heardSince = null;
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
    // Open the books on this one. `fromVoice` is set from whether an
    // instruction was outstanding when the decision was taken — it is
    // deliberately not "did it do what I asked", because a creature that
    // reconsiders after hearing you was still influenced by you, and crediting
    // only literal compliance would score the wrong thing.
    this.before = this.snapshot(c);
    this.startedAt = this.planAt;
    this.fromVoice = !!said;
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
    // This plan answers something you said, so its line IS the reply. The
    // garden voices it; the planner has no opinion about speakers or panels.
    if (said) this.w.answered?.(c, this.plan, said);
    return this.plan;
  }

  /**
   * The conversation so far, for the prompt. What was just said arrives as
   * `said`, and the garden has usually already written it into the transcript
   * too — sending both would show the planner the same sentence twice, once as
   * history and once as the thing to answer.
   */
  transcript(c, said) {
    const turns = (c.chat || []).slice(-7);
    const last = turns[turns.length - 1];
    if (said && last && last.who === "you" && last.text === said) turns.pop();
    return turns.slice(-6).map((t) => `${t.who}: ${t.text}`);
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
      case "feed_child": {
        const k = w.hungryChild?.(c);
        if (!k) break;                       // nobody needs it; wander
        target = k.pos;
        if (w.dist(c, target) <= w.feedRange()) { act = "feed"; target = null; }
        break;
      }
      case "drop_it":        act = "drop"; break;
      case "eat":            target = w.nearestFruit(c); break;
      case "eat_the_tree":   target = w.tree(); break;      // the off-limits one
      case "go_look":        target = w.curiosity(c); break;
      case "drink":          target = w.nearestWater(c); break;
      case "go_shelter":     target = w.shelter(); break;
      case "approach_human": target = w.human(); break;
      case "follow_other":   target = w.other(c)?.group.position ?? null; break;
      case "push_stone": {
        // The SHARED stone, not whichever one happens to be nearest.
        //
        // Nearest-first meant two creatures could both choose to cooperate and
        // still never meet: one stops at the stone it passed, the other is at the
        // stone it aimed for, both push, nothing moves. A convention both resolve
        // identically is the whole fix.
        const st = w.sharedStone?.() ?? (w.nearestStone(c) || w.anyUnplacedStone());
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
