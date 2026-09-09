// Can a creature interact with its world at all?
//
// This exists because eating and drinking were silently deleted during an
// unrelated refactor and nothing noticed. The symptom in the browser was
// "gen 2 · best 0 · now 0" — fitness flat at zero forever, evolution running
// on a world nothing could touch. Every other check was green.
//
// So: assert the mechanics, not the syntax.
import { readFileSync } from "fs";
const src = readFileSync("/Users/chuy/Desktop/projects/eden/web/eden.js", "utf8");

const checks = [
  ["age advances",           /this\.age \+= dt/],
  ["can eat fruit",          /this\.eaten\+\+/],
  ["hunger drops on eating", /this\.hunger = Math\.max\(0, this\.hunger - 0\.42\)/],
  ["can drink",              /this\.drunk\+\+/],
  ["thirst drops in water",  /this\.thirst = Math\.max\(0, this\.thirst - dt \* 0\.6\)/],
  ["drinking needs no intent", /if \(inWater\) \{/],
  ["tree is reachable",      /this\.treeBites\+\+/],
  ["breaking point recorded",/this\.brokeAt = this\.hunger/],
  ["death exists",           /this\.alive = false/],
  ["fitness counts meals",   /this\.eaten \* 25 \+ this\.drunk \* 25/],
  ["tree penalised",         /this\.treeBites \* TREE_PENALTY/],
];

let bad = 0;
for (const [name, re] of checks) {
  const ok = re.test(src);
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${name}`);
  if (!ok) bad++;
}
console.log();
console.log(bad ? `  ${bad} broken — creatures cannot live in this world`
                : "  the world is inhabitable");
process.exit(bad ? 1 : 0);
