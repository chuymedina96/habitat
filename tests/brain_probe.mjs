import { Brain, WORDS } from "/Users/chuy/Desktop/projects/eden/web/brain.js";

const N_VISION = 32 * 24, N_NEEDS = 3;
const N_SENSES = N_VISION + N_NEEDS + WORDS.length;
const b = new Brain(N_SENSES, 32, 3);

// A fixed pretend scene so the ONLY thing changing is the word channel.
const scene = new Float32Array(N_SENSES);
// Centred, matching what downsampleForBrain() now produces. The first version
// of this test fed 0.2..0.6 and reported saturation that was the TEST's fault.
for (let i = 0; i < N_VISION; i++) scene[i] = Math.random() * 0.4 + 0.2 - 0.5;
scene[N_VISION] = 0.6; scene[N_VISION + 1] = 0.4; scene[N_VISION + 2] = 0.5;

const silent = Float32Array.from(b.think(scene));

console.log("Q1 — does a spoken word change what the brain does?");
console.log(`   silence        fwd ${silent[0].toFixed(3)}  turn ${silent[1].toFixed(3)}  eat ${silent[2].toFixed(3)}`);
let moved = 0;
for (const w of WORDS) {
  const s = Float32Array.from(scene);
  s[N_VISION + N_NEEDS + WORDS.indexOf(w)] = 1;
  const out = b.think(s);
  const d = Math.max(...[0,1,2].map(i => Math.abs(out[i] - silent[i])));
  if (d > 0.001) moved++;
  console.log(`   "${w}"${" ".repeat(9 - w.length)}fwd ${out[0].toFixed(3)}  turn ${out[1].toFixed(3)}  eat ${out[2].toFixed(3)}   Δ ${d.toFixed(4)}`);
}
console.log(`   → ${moved}/${WORDS.length} words measurably change behaviour\n`);

console.log("Q2 — does reinforcement actually move it?");
const s2 = Float32Array.from(scene);
s2[N_VISION + N_NEEDS + WORDS.indexOf("come")] = 1;
const before = Float32Array.from(b.think(s2));
for (let i = 0; i < 30; i++) { b.think(s2); b.reinforce(+1); }
const after = b.think(s2);
console.log(`   before "good" x30   fwd ${before[0].toFixed(3)}`);
console.log(`   after               fwd ${after[0].toFixed(3)}`);
console.log(`   → shift ${(after[0] - before[0]).toFixed(4)}\n`);

console.log("Q3 — is the hidden layer alive, or saturated?");
const h = b.aHid;
const lit = [...h].filter(v => Math.abs(v) > 0.5).length;
const pinned = [...h].filter(v => Math.abs(v) > 0.99).length;
console.log(`   ${lit}/32 lit,  ${pinned}/32 pinned at ±1`);
console.log(`   → ${pinned > 24 ? "SATURATED — the panel would be a wall of colour" : "healthy spread"}`);
