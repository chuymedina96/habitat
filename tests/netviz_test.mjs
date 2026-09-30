// Does the diagram actually draw something readable?
//
// Two failure modes to rule out: nothing survives the contribution threshold
// (an empty diagram), or everything does (an unreadable web of 800 lines).
import { Brain, WORDS } from "/Users/chuy/Desktop/projects/eden/web/brain.js";
import { NetViz } from "/Users/chuy/Desktop/projects/eden/web/netviz.js";

const N_VISION = 32 * 24, N_NEEDS = 3, N_CONCEPTS = 8, N_HIDDEN = 32;
const N_SENSES = N_VISION + N_NEEDS + WORDS.length + N_CONCEPTS;
const brain = new Brain(N_SENSES, N_HIDDEN, 3 + N_CONCEPTS);

// A plausible frame: centred vision, mid needs, one word heard.
const senses = new Float32Array(N_SENSES);
for (let i = 0; i < N_VISION; i++) senses[i] = Math.random() * 0.4 - 0.2;
senses[N_VISION] = 0.62; senses[N_VISION + 1] = 0.31; senses[N_VISION + 2] = 0.55;
senses[N_VISION + N_NEEDS + 0] = 1;         // heard "come"
brain.think(senses);

// Count strokes by instrumenting a fake context.
let strokes = 0, arcs = 0, texts = 0;
const ctx = {
  clearRect(){}, beginPath(){}, arc(){ arcs++; }, fill(){}, stroke(){ strokes++; },
  moveTo(){}, bezierCurveTo(){}, fillRect(){}, fillText(){ texts++; }, scale(){},
  createLinearGradient: () => ({ addColorStop(){} }),
  set fillStyle(v){}, set strokeStyle(v){}, set lineWidth(v){},
  set font(v){}, set textAlign(v){},
};
const canvas = { width: 560, height: 176, getContext: () => ctx };
// nMemory included, or the last 32 inputs are simply not drawn and the test
// happily passes on a diagram that omits the only input which is not the world.
const N_MEMORY = N_HIDDEN;
const viz = new NetViz(canvas, { nVision:N_VISION, nNeeds:N_NEEDS,
  nWords:WORDS.length, nConcepts:N_CONCEPTS, nHidden:N_HIDDEN,
  nMemory:N_MEMORY });
viz.draw(brain, 0.016);

// 26 input bands as before, plus 4 memory bands.
const nodes = 26 + 4 + N_HIDDEN + (3 + N_CONCEPTS);
console.log(`  edges stroked : ${strokes}`);
console.log(`  nodes drawn   : ${arcs}  (expected ${nodes})`);
console.log(`  labels        : ${texts}`);
console.log();
console.log("  not empty          :", strokes > 20 ? "ok" : "FAIL — diagram would be blank");
console.log("  not a hairball     :", strokes <= 200 ? "ok" : `FAIL — ${strokes} lines is mud`);
console.log("  every node drawn   :", arcs === nodes ? "ok" : `FAIL — ${arcs} vs ${nodes}`);
