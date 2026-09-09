import { ProbeSet } from "/Users/chuy/Desktop/projects/eden/web/probes.js";

const N = 32;
const set = new ProbeSet(N);

// Two synthetic worlds sharing one hidden vector:
//   - "fruit" IS encoded: units 0-3 fire when it's true
//   - "tree"  is NOT encoded at all: pure noise, no relationship
// A trustworthy probe system must find the first and REFUSE the second.
for (let t = 0; t < 6000; t++) {
  const fruit = Math.random() < 0.4 ? 1 : 0;
  const water = Math.random() < 0.3 ? 1 : 0;
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) h[i] = (Math.random() - 0.5) * 0.6;
  if (fruit) for (let i = 0; i < 4; i++) h[i] += 0.8;
  if (water) for (let i = 8; i < 11; i++) h[i] -= 0.7;
  set.update(h, {
    fruit, water,
    tree: Math.random() < 0.25 ? 1 : 0,     // unrelated to h — must read absent
    hungry: 0, thirsty: 0, heard: 0,
  });
}

console.log("  after 6000 samples:\n");
for (const r of set.read()) {
  const pad = r.name.padEnd(14);
  console.log(`    ${pad} acc ${(r.acc*100).toFixed(0)}%   skill ${r.skill.toFixed(2)}   ${r.verdict}`);
}
const byName = Object.fromEntries(set.read().map(r => [r.name, r]));
console.log();
console.log("  encoded fact found      :", byName["fruit in view"].verdict === "clear" ? "YES" : "NO — " + byName["fruit in view"].verdict);
console.log("  encoded fact found      :", byName["water near"].verdict === "clear" ? "YES" : "NO — " + byName["water near"].verdict);
console.log("  unencoded fact refused  :", byName["tree near"].verdict === "absent" ? "YES" : "NO — claimed " + byName["tree near"].verdict);
