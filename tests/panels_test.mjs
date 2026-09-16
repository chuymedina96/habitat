// Is every panel in the page actually written to?
//
// A splice from one panel's code to another's once swallowed four of them —
// the log, the planner, the shelter and the society readout. The module still
// evaluated, the game still ran, and those panels were simply blank forever.
// Nothing else here would have caught it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "web", "eden.js"), "utf8");
const html = readFileSync(join(root, "web", "index.html"), "utf8");

// Elements the code legitimately never writes to by id: canvases it grabs once
// at startup, and containers that only hold other things.
const STATIC = new Set([
  "vision", "keys", "hud", "net", "lex", "scene", "sayto",
  "title",          // fixed text, styled by CSS, never rewritten
]);

const ids = [...html.matchAll(/id="([a-zA-Z0-9-]+)"/g)]
  .map((m) => m[1])
  .filter((id) => !STATIC.has(id));

let bad = 0;
for (const id of ids) {
  if (!js.includes(`getElementById("${id}")`)) {
    console.log(`    ✗ #${id} exists in the page but nothing ever writes to it`);
    bad++;
  }
}
console.log(bad
  ? `  ${bad} orphaned panel(s)`
  : `  ✓ all ${ids.length} panels are written to`);
process.exit(bad ? 1 : 0);
