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
const js = readFileSync(join(root, "web", "habitat.js"), "utf8");
const html = readFileSync(join(root, "web", "index.html"), "utf8");

// Elements the code legitimately never writes to by id: canvases it grabs once
// at startup, and containers that only hold other things.
const STATIC = new Set([
  "vision", "keys", "hud", "net", "lex", "scene", "sayto",
  "title",          // fixed text, styled by CSS, never rewritten
  "stage",          // the renderer's container; sized, never written to
]);

// Controls, as opposed to readouts.
//
// A button's label is written in the HTML and never changed — what matters is
// whether anything LISTENS to it. So these are held to a different and weaker
// standard: the id has to appear in the code somewhere. That still catches a
// button nobody ever wired up, which is the failure that matters for a control
// and is exactly what shipped here — an explainer whose only routes in were a key
// nobody guesses and a link inside a block that is display:none on a phone.
const CONTROLS = new Set(["about-btn", "about-link"]);

const ids = [...html.matchAll(/id="([a-zA-Z0-9-]+)"/g)]
  .map((m) => m[1])
  .filter((id) => !STATIC.has(id));

let bad = 0;
let panels = 0, controls = 0;
for (const id of ids) {
  if (CONTROLS.has(id)) {
    // Wired by a loop over an array of ids, or by a direct lookup — either is
    // reachable, and requiring one spelling would just push people to the other.
    if (!js.includes(`"${id}"`)) {
      console.log(`    ✗ #${id} is a control that nothing listens to`);
      bad++;
    } else controls++;
    continue;
  }
  if (!js.includes(`getElementById("${id}")`)) {
    console.log(`    ✗ #${id} exists in the page but nothing ever writes to it`);
    bad++;
  } else panels++;
}
console.log(bad
  ? `  ${bad} orphaned element(s)`
  : `  ✓ all ${panels} panels written to, all ${controls} controls wired`);
process.exit(bad ? 1 : 0);
