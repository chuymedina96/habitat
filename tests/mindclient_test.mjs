// The client decides how much money this project spends.
//
// Every request to the mind server is a paid API call, so caching, coalescing
// and throttling are not tidiness — they are the bill. This asserts each one
// actually prevents a request, and that memory stays bounded over a long
// session rather than growing with it.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "web", "mindclient.js");

/* ── harness ───────────────────────────────────────────────────────── */
let calls = [];                 // every fetch that actually left
let respond = async () => ({ word: "come" });
let clock = 0;

function load() {
  let code = readFileSync(SRC, "utf8").replace(/^export /gm, "");
  code += "\nthis.__api = { ask, mindStatusLine, mindState, __stats };";
  const ctx = {
    fetch: async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body) });
      const d = await respond();
      if (d.__throw) throw new Error("network down");
      return { json: async () => d };
    },
    performance: { now: () => clock },
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.__api;
}

function reset() {
  calls = [];
  clock = 0;
  respond = async () => ({ word: "come" });
  return load();
}

let pass = 0, fail = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); pass++; process.stdout.write("."); }
  catch (e) { fail++; failures.push([name, e.message]); process.stdout.write("F"); }
}
const eq = (a, b, what = "") => {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const ok = (c, w) => { if (!c) throw new Error(w || "expected truthy"); };

/* ── caching: the cheapest request is the one never sent ───────────── */
await test("a repeated interpretation costs one request", async () => {
  const api = reset();
  await api.ask("interpret", { said: "come here" }, "come here");
  await api.ask("interpret", { said: "come here" }, "come here");
  await api.ask("interpret", { said: "come here" }, "come here");
  eq(calls.length, 1, "network calls");
});

await test("a different phrase is a different request", async () => {
  const api = reset();
  await api.ask("interpret", { said: "come" }, "come");
  await api.ask("interpret", { said: "stop" }, "stop");
  eq(calls.length, 2, "network calls");
});

await test("replies are NEVER cached — state changes every time", async () => {
  const api = reset();
  respond = async () => ({ text: "hello" });
  await api.ask("converse", { said: "hi", hunger: 0.3 });
  await api.ask("converse", { said: "hi", hunger: 0.3 });
  eq(calls.length, 2, "converse must always hit the network");
});

await test("a failed interpretation is not cached as an answer", async () => {
  const api = reset();
  respond = async () => ({ word: "none", quota: true });
  await api.ask("interpret", { said: "hola" }, "hola");
  respond = async () => ({ word: "come" });
  await api.ask("interpret", { said: "hola" }, "hola");
  eq(calls.length, 2, "must retry after a quota failure, not serve the failure");
});

/* ── coalescing: concurrent duplicates share one round trip ────────── */
await test("simultaneous identical asks make ONE request", async () => {
  const api = reset();
  let release;
  respond = () => new Promise((r) => { release = () => r({ word: "come" }); });
  const all = Promise.all([
    api.ask("interpret", { said: "come" }, "come"),
    api.ask("interpret", { said: "come" }, "come"),
    api.ask("interpret", { said: "come" }, "come"),
  ]);
  release();
  const out = await all;
  eq(calls.length, 1, "network calls");
  eq(out.map((o) => o.word), ["come", "come", "come"], "all three get the answer");
});

await test("in-flight map is emptied afterwards, so it cannot leak", async () => {
  const api = reset();
  await api.ask("interpret", { said: "x" }, "x");
  eq(api.__stats().inflight, 0, "inflight");
});

/* ── throttling: the timer-driven kinds cannot flood ───────────────── */
await test("dialogue is throttled to one call per interval", async () => {
  const api = reset();
  respond = async () => ({ text: "Atlas: hi\nEve: hi" });
  await api.ask("dialogue", { a: 1 });
  await api.ask("dialogue", { a: 2 });
  await api.ask("dialogue", { a: 3 });
  eq(calls.length, 1, "network calls");
});

await test("throttled calls return null rather than a stale answer", async () => {
  const api = reset();
  respond = async () => ({ text: "first" });
  await api.ask("dialogue", { a: 1 });
  eq(await api.ask("dialogue", { a: 2 }), null, "second call");
});

await test("the throttle opens again once the interval passes", async () => {
  const api = reset();
  respond = async () => ({ text: "x" });
  await api.ask("dialogue", { a: 1 });
  // Past the dialogue gap. Deliberately generous rather than pinned to the
  // exact constant: the interval is a pacing choice that will be tuned, and a
  // test that fails every time someone slows the conversation down is noise.
  clock += 60000;
  await api.ask("dialogue", { a: 2 });
  eq(calls.length, 2, "network calls");
});

await test("conversation is NOT throttled — you asked, it should answer", async () => {
  const api = reset();
  respond = async () => ({ text: "x" });
  await api.ask("converse", { said: "a" });
  await api.ask("converse", { said: "b" });
  eq(calls.length, 2, "both should go through");
});

/* ── memory stays bounded across a long session ────────────────────── */
await test("cache is capped, so an overnight run cannot grow forever", async () => {
  const api = reset();
  for (let i = 0; i < 900; i++) {
    respond = async () => ({ word: "come" });
    await api.ask("interpret", { said: `phrase ${i}` }, `phrase ${i}`);
  }
  const n = api.__stats().cached;
  ok(n <= 400, `cache should be capped at 400, is ${n}`);
});

await test("eviction is oldest-first, so recent phrases stay cached", async () => {
  const api = reset();
  for (let i = 0; i < 500; i++) await api.ask("interpret", { said: `p${i}` }, `p${i}`);
  const before = calls.length;
  await api.ask("interpret", { said: "p499" }, "p499");     // most recent
  eq(calls.length, before, "the newest entry must still be cached");
});

/* ── failure states are distinguishable ────────────────────────────── */
await test("quota is reported as quota", async () => {
  const api = reset();
  respond = async () => ({ text: "", quota: true });
  await api.ask("converse", { said: "hi" });
  ok(api.mindState.quota, "quota flag");
  ok(api.mindStatusLine().includes("quota"), "status mentions quota");
});

await test("busy is not reported as quota", async () => {
  const api = reset();
  respond = async () => ({ text: "", busy: true });
  await api.ask("converse", { said: "hi" });
  ok(api.mindState.busy && !api.mindState.quota, "busy, not quota");
});

await test("a dead server is reported as offline, not as a refusal", async () => {
  const api = reset();
  respond = async () => ({ __throw: true });
  const d = await api.ask("converse", { said: "hi" });
  eq(d, null, "returns null");
  ok(api.mindState.offline, "offline flag");
  ok(api.mindStatusLine().includes("mind server"), "status names the server");
});

await test("recovering clears the error state", async () => {
  const api = reset();
  respond = async () => ({ __throw: true });
  await api.ask("converse", { said: "hi" });
  respond = async () => ({ text: "back" });
  await api.ask("converse", { said: "hi" });
  eq(api.mindStatusLine(), "", "status should be clear again");
});

/* ── report ────────────────────────────────────────────────────────── */
console.log(`\n\n  ${pass} passed, ${fail} failed`);
for (const [n, m] of failures) console.log(`  FAIL  ${n}\n        ${m}`);
process.exit(fail ? 1 : 0);
