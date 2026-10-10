// Who answers when you speak?
//
// Two minds used to answer the same sentence. The reflex voice, which has no
// language, called anything outside its seven words "a sound I cannot decode";
// the planner understood it and acted on it, and its reply was never spoken.
// You heard confusion and watched compliance.
//
// The claim now: while a creature is planned, the reply you hear is the line of
// the plan made in answer to you. That is checked both ways — a plan made with
// nothing said must NOT speak as a reply, or every routine re-plan would start
// talking over you and the test would pass for the wrong reason.

import { Planner } from "../web/planner.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

// The mind server, stubbed. Each test sets what the next /plan returns, and
// every request body is kept so we can read what the planner was told.
let next = null;
const sent = [];
globalThis.fetch = async (url, opts) => {
  sent.push(JSON.parse(opts.body));
  const d = typeof next === "function" ? await next() : next;
  return { json: async () => d };
};

// A world that answers every accessor with something inert, plus the two hooks
// under test. The planner only reads the world; nothing here is load-bearing
// except `answered` and `unanswered`.
function makeWorld() {
  const log = { answered: [], unanswered: [] };
  const hooks = {
    answered: (c, plan, said) => log.answered.push({ c, plan, said }),
    unanswered: (c, said, why) => log.unanswered.push({ c, said, why }),
  };
  const w = new Proxy(hooks, {
    get: (t, k) => (k in t ? t[k] : () => 0),
  });
  return { w, log };
}
let n = 0;
const creature = () => ({
  name: `C${++n}`,          // its own throttle lane, so tests do not gate each other
  hunger: 0.3, thirst: 0.3, warmth: 1, eaten: 0, seen: new Set(), chat: [],
});
const plan = (say, goal = "follow_other") =>
  ({ plan: { goal, target: "", say, why: "you asked" } });

console.log("\n  A PLAN MADE FOR YOU IS THE ANSWER\n");
{
  const { w, log } = makeWorld();
  const p = new Planner(w), c = creature();
  p.heard("come over here by the water");
  next = plan("Coming to you by the water.");
  await p.think(c);
  ok("the planner's line is delivered as the reply", log.answered.length === 1
     && log.answered[0].plan.say === "Coming to you by the water.");
  ok("it is delivered as the answer to what was actually said",
     log.answered[0]?.said === "come over here by the water");
  ok("the planner was given the sentence itself, not a seven-word reduction",
     sent.at(-1).said === "come over here by the water");
  ok("and the instruction is consumed once answered", p.heardSince === null);
}

console.log("\n  A ROUTINE PLAN IS NOT A REPLY\n");
{
  // The other half. Without it, a hook called on EVERY plan would pass the
  // first section too, and the creature would talk over you every nine seconds.
  const { w, log } = makeWorld();
  const p = new Planner(w), c = creature();
  next = plan("I go and look at the tree.", "go_look");
  await p.think(c);
  ok("a plan made with nothing said is not spoken as a reply",
     p.plan?.goal === "go_look" && log.answered.length === 0);
}

console.log("\n  THE SENTENCE IS NOT SENT TWICE\n");
{
  const { w } = makeWorld();
  const p = new Planner(w), c = creature();
  c.chat = [{ who: "you", text: "why?" }, { who: c.name, text: "Hungry." },
            { who: "you", text: "go drink" }];
  p.heard("go drink");
  next = plan("Going to drink.", "drink");
  await p.think(c);
  const chat = sent.at(-1).chat;
  ok("the history ends before the thing being answered",
     chat.at(-1) === `${c.name}: Hungry.` && !chat.includes("you: go drink"));
  ok("earlier turns are kept", chat[0] === "you: why?");
}

console.log("\n  SPEAKING TWICE QUICKLY\n");
{
  // The second sentence arrives while the first is being planned. It used to be
  // cleared along with the first, so it was never answered at all.
  const { w, log } = makeWorld();
  const p = new Planner(w), c = creature();
  p.heard("wait there");
  next = async () => { p.heard("actually, come here"); return plan("I'll wait.", "wait"); };
  await p.think(c);
  ok("the first sentence is answered", log.answered[0]?.said === "wait there");
  ok("the second is still waiting for its own answer",
     p.heardSince === "actually, come here");
  ok("and it will be thought about again", p.lastSig === "");
}

console.log("\n  WHEN THE MIND CANNOT ANSWER\n");
{
  const { w, log } = makeWorld();
  const p = new Planner(w), c = creature();
  p.heard("come here");
  next = { plan: null, quota: true };
  await p.think(c);
  ok("a spent quota is reported to the listener, not left as silence",
     log.unanswered.length === 1 && /quota/.test(log.unanswered[0].why));
  ok("nothing was spoken as if it had understood", log.answered.length === 0);
  ok("and what you said is kept for when it can answer", p.heardSince === "come here");

  const b = makeWorld(), q = new Planner(b.w), d = creature();
  q.heard("come here");
  next = { plan: null, busy: true };
  await q.think(d);
  ok("a busy upstream is retried quietly rather than reported",
     b.log.unanswered.length === 0 && q.heardSince === "come here");
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
if (fail) process.exit(1);
