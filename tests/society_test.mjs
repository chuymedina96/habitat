// Do signalling and obedience actually pay?
//
// This is the load-bearing claim of the whole communication feature. The
// channel between the creatures carried real activations from the start, but
// fitness came only from eating, drinking and surviving — so a creature that
// signalled something useful did exactly as well as one firing units at random.
// Nothing could select for meaning.
//
// The danger with a fix like that is paying for the wrong thing. If babble
// earns, or a signal nobody could hear earns, or one meal pays twice, then the
// number goes up and nothing has been learned — which looks identical from the
// outside. So every one of those cases is checked here explicitly.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "web", "habitat.js");

/* ── pull the economics out of habitat.js without booting the game ────── */
function load() {
  const src = readFileSync(SRC, "utf8");
  const from = src.indexOf("const SIGNAL_MEMORY_MS");
  const to = src.indexOf("// ── obedience has to pay ─");
  if (from < 0 || to < 0) throw new Error("signal-credit block not found");

  const oFrom = src.indexOf("const OBEY_WINDOW_MS");
  // End at the weather section, not at evolution: the rain code sits between
  // them and pulls in three.js, which this test has no business constructing.
  // End at whichever section comes first after obedience. New world features
  // (shelter, weather) keep getting inserted here, and each one pulled three.js
  // into a test that has no business constructing it.
  let oTo = Infinity;
  for (const marker of ["// ── shelter:", "// ── weather ──", "// ── evolution ──"]) {
    const i = src.indexOf(marker);
    if (i > oFrom && i < oTo) oTo = i;
  }
  if (!Number.isFinite(oTo)) oTo = -1;
  if (oFrom < 0 || oTo < 0 || oTo < oFrom) throw new Error("obedience block not found");

  let clock = 0;
  const ctx = {
    performance: { now: () => clock },
    console,
    crew: [],
    camera: { position: { x: 0, y: 2, z: 0 } },
    THREE: { Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
    flash: () => {},
    logEvent: () => {},   // the log is not what these tests are about
    // These tests are about the reflex net's own obedience, so it is
    // never the planner-driven case.
    isPlanned: () => false,
    HEAR_THRESHOLD: 0.10,
    __tick: (ms) => { clock += ms; },
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(from, to) + "\n" + src.slice(oFrom, oTo)
    + "\nthis.__api = { noteSignal, creditSignaller, helpLog, "
    + "commandIssued, judgeObedience, obedienceRate, obeyLog, "
    + "SIGNAL_MEMORY_MS, SIGNAL_MIN };", ctx);
  return ctx;
}

function creature(name, over = {}) {
  return {
    name, helped: 0, obeyed: 0, commands: 0, eaten: 0, speed: 3,
    lastSignal: null,
    group: { position: { x: 0, y: 0, z: 0 } },
    brain: {
      nudges: [], shaped: [], traceCleared: 0,
      // Shaping fires many times with a small lr; the final verdict fires once
      // with the default. Separating them lets the tests assert on the verdict
      // without drowning in shaping noise.
      reinforce(sign, lr) { (lr && lr < 0.001 ? this.shaped : this.nudges).push(sign); },
      clearTrace() { this.traceCleared++; },
    },
    ...over,
  };
}

function fresh() {
  const ctx = load();
  const a = creature("Atlas"), b = creature("Nova");
  ctx.crew.length = 0;
  ctx.crew.push(a, b);
  ctx.__api.helpLog.length = 0;
  ctx.__api.obeyLog.length = 0;
  return { ...ctx.__api, a, b, tick: ctx.__tick, ctx };
}

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; process.stdout.write("."); }
  catch (e) { fail++; failures.push([name, e.message]); process.stdout.write("F"); }
}
const eq = (x, y, w = "") => {
  if (x !== y) throw new Error(`${w} expected ${y}, got ${x}`);
};
const ok = (c, w) => { if (!c) throw new Error(w || "expected truthy"); };

/* ── signalling earns, but only when it is a message ───────────────── */
test("a useful signal followed by a meal pays the signaller", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);    // Atlas sees food, Nova can hear
  s.tick(1000);
  s.creditSignaller(s.b, "food");              // Nova eats
  eq(s.a.helped, 1, "Atlas's credit");
});

test("BABBLE EARNS NOTHING — signalling while seeing no food", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.9, false, false, 0.5);   // loud, but nothing to report
  s.tick(1000);
  s.creditSignaller(s.b, "food");
  eq(s.a.helped, 0, "must not pay for noise");
});

test("babble must not overwrite a signal that was actually useful", () => {
  // This is what the "saw nothing" guard is really for. Both guards block a
  // credit for babble, so removing either alone changes nothing — but only this
  // one stops a useless signal from CLOBBERING a good one that has not been
  // cashed in yet.
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);    // Atlas spots food and says so
  s.tick(500);
  s.noteSignal(s.a, 0.9, false, false, 0.5);   // then babbles at nothing
  s.tick(500);
  s.creditSignaller(s.b, "food");              // Nova eats what he pointed out
  eq(s.a.helped, 1, "the earlier real signal must survive the babble");
});

test("a signal nobody could hear earns nothing", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.9, true, false, 0.02);   // too far to be received
  s.tick(1000);
  s.creditSignaller(s.b, "food");
  eq(s.a.helped, 0, "out of earshot must not pay");
});

test("a signal too weak to be a signal earns nothing", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.05, true, false, 0.5);
  s.tick(1000);
  s.creditSignaller(s.b, "food");
  eq(s.a.helped, 0, "below threshold must not pay");
});

test("a stale signal earns nothing", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);
  s.tick(s.SIGNAL_MEMORY_MS + 500);            // long after the fact
  s.creditSignaller(s.b, "food");
  eq(s.a.helped, 0, "expired signal must not pay");
});

test("food signals do not pay for water, or the reverse", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);    // saw food only
  s.tick(500);
  s.creditSignaller(s.b, "water");             // Nova drank
  eq(s.a.helped, 0, "wrong resource must not pay");
});

test("ONE MEAL PAYS ONCE — no farming a single signal", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);
  s.tick(200);
  s.creditSignaller(s.b, "food");
  s.creditSignaller(s.b, "food");
  s.creditSignaller(s.b, "food");
  eq(s.a.helped, 1, "credit must be consumed");
});

test("a creature cannot pay itself", () => {
  const s = fresh();
  s.noteSignal(s.a, 0.8, true, false, 0.5);
  s.tick(200);
  s.creditSignaller(s.a, "food");              // Atlas eats his own tip-off
  eq(s.a.helped, 0, "self-credit must not happen");
});

test("the help log stays bounded over a long run", () => {
  const s = fresh();
  for (let i = 0; i < 200; i++) {
    s.noteSignal(s.a, 0.8, true, false, 0.5);
    s.tick(100);
    s.creditSignaller(s.b, "food");
  }
  ok(s.helpLog.length <= 40, `helpLog should be capped, is ${s.helpLog.length}`);
  eq(s.a.helped, 200, "every genuine credit still counted");
});

/* ── obedience is judged by the world, not by hand ─────────────────── */
test("coming when called is rewarded", () => {
  const s = fresh();
  s.a.group.position.x = 10;                   // 10m from the viewer at origin
  s.commandIssued("come", s.a);
  s.a.group.position.x = 6;                    // closed 4m
  s.tick(800);
  s.judgeObedience();
  eq(s.a.obeyed, 1, "obeyed");
  eq(s.a.brain.nudges[0], +1, "reinforced positively");
});

test("ignoring a command is punished once the window closes", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.tick(6000);                                // window expires, no movement
  s.judgeObedience();
  eq(s.a.obeyed, 0, "not obeyed");
  eq(s.a.brain.nudges[0], -1, "reinforced negatively");
});

test("judgement waits — it does not punish before the window closes", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.tick(500);
  s.judgeObedience();
  eq(s.a.brain.nudges.length, 0, "must still be deciding");
});

test("drifting closer by a hair is not obedience", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.a.group.position.x = 9.6;                  // 0.4m, under the threshold
  s.tick(6000);
  s.judgeObedience();
  eq(s.a.obeyed, 0, "noise must not count as compliance");
});

test("stopping when told is rewarded", () => {
  const s = fresh();
  s.commandIssued("stop", s.a);
  s.a.speed = 0.1;
  s.tick(1500);
  s.judgeObedience();
  eq(s.a.obeyed, 1, "obeyed stop");
});

test("still moving after 'stop' is not obedience", () => {
  const s = fresh();
  s.commandIssued("stop", s.a);
  s.a.speed = 4;
  s.tick(6000);
  s.judgeObedience();
  eq(s.a.obeyed, 0, "must not count");
});

test("eating when told is rewarded", () => {
  const s = fresh();
  s.commandIssued("eat", s.a);
  s.a.eaten += 1;
  s.tick(800);
  s.judgeObedience();
  eq(s.a.obeyed, 1, "obeyed eat");
});

test("a PLANNER-driven creature is not reinforced for obeying", () => {
  // The compliance would be GPT's, not the network's. Crediting the reflex net
  // for it is the same mistake evolution was making: praising a system for a
  // decision it did not take.
  const s = fresh();
  s.ctx.isPlanned = () => true;              // planner has the wheel
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.a.group.position.x = 6;
  s.tick(800);
  s.judgeObedience();
  eq(s.a.obeyed, 1, "it still counts as obeyed");
  eq(s.a.brain.nudges.length, 0, "but the NET must not be reinforced for it");
  s.ctx.isPlanned = () => false;
});

test("a word that is not a command opens no window", () => {
  const s = fresh();
  s.commandIssued("good", s.a);
  s.tick(6000);
  s.judgeObedience();
  eq(s.a.commands, 0, "good/no are reinforcement, not commands");
  eq(s.a.brain.nudges.length, 0, "no judgement to make");
});

test("every command is counted, obeyed or not", () => {
  const s = fresh();
  for (let i = 0; i < 3; i++) {
    s.a.group.position.x = 10;
    s.commandIssued("come", s.a);
    s.tick(6000);
    s.judgeObedience();
  }
  eq(s.a.commands, 3, "commands issued");
  eq(s.a.obeyed, 0, "none obeyed");
});

test("obedience rate stays null until there is enough to report", () => {
  const s = fresh();
  s.commandIssued("stop", s.a);
  s.a.speed = 0.1; s.tick(1500); s.judgeObedience();
  eq(s.obedienceRate(), null, "one sample is not a rate");
});

test("obedience rate reflects the record", () => {
  const s = fresh();
  for (let i = 0; i < 4; i++) {
    s.commandIssued("stop", s.a);
    s.a.speed = i < 3 ? 0.1 : 5;               // 3 of 4 obeyed
    // The fourth must run past the full window: while it is still inside it the
    // creature has not yet failed, and judging early would be punishing it for
    // not having reacted yet.
    s.tick(i < 3 ? 2000 : 6000);
    s.judgeObedience();
  }
  eq(s.obedienceRate(), 0.75, "rate");
});

test("the eligibility trace is cleared when a command opens", () => {
  // Whatever it was doing before you spoke had nothing to do with your command
  // and must not be credited to it.
  const s = fresh();
  s.commandIssued("come", s.a);
  eq(s.a.brain.traceCleared, 1, "trace cleared on a new command");
});

test("coming closer is rewarded continuously, not just at the end", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.a.group.position.x = 9;  s.tick(300); s.judgeObedience();   // closing
  s.a.group.position.x = 8;  s.tick(300); s.judgeObedience();   // closing
  ok(s.a.brain.shaped.length >= 2, "should have been nudged while approaching");
  ok(s.a.brain.shaped.every((n) => n === +1), "and every nudge positive");
});

test("walking away during 'come' is discouraged while it happens", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.a.group.position.x = 12; s.tick(300); s.judgeObedience();
  ok(s.a.brain.shaped.includes(-1), "retreating should be nudged negatively");
});

test("a superseded command is judged, not silently dropped", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.tick(3000);                                // had a fair chance, ignored it
  s.commandIssued("stop", s.a);                // you change your mind
  eq(s.a.commands, 2, "both commands counted");
  eq(s.obeyLog.length, 1, "the abandoned one was judged");
  eq(s.obeyLog[0].ok, false, "and judged as ignored");
});

test("changing your mind immediately does NOT punish the creature", () => {
  const s = fresh();
  s.a.group.position.x = 10;
  s.commandIssued("come", s.a);
  s.tick(300);                                 // you correct yourself at once
  s.commandIssued("stop", s.a);
  eq(s.obeyLog.length, 0, "no judgement — it had no chance to react");
  eq(s.a.brain.nudges.length, 0, "and no nudge");
});

test("the obedience log stays bounded", () => {
  const s = fresh();
  for (let i = 0; i < 100; i++) {
    s.commandIssued("stop", s.a);
    s.a.speed = 0.1; s.tick(2000); s.judgeObedience();
  }
  ok(s.obeyLog.length <= 30, `obeyLog should be capped, is ${s.obeyLog.length}`);
});

console.log(`\n\n  ${pass} passed, ${fail} failed`);
for (const [n, m] of failures) console.log(`  FAIL  ${n}\n        ${m}`);
process.exit(fail ? 1 : 0);
