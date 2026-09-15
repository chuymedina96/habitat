import { Lexicon, CONCEPTS } from "/Users/chuy/Desktop/projects/eden/web/lexicon.js";

// Three units with known behaviour, to check the discovery works both ways:
//   u0 fires WITH water        → should be found, positive
//   u1 fires AGAINST hunger    → should be found, negative
//   u2 is pure noise           → must be reported as "—", not labelled
const lex = new Lexicon(3);
for (let t = 0; t < 4000; t++) {
  const water  = Math.random() < 0.35 ? 1 : 0;
  const hungry = Math.random() < 0.45 ? 1 : 0;
  const facts = [0, water, 0, hungry, 0, 0, 0, 0];   // matches CONCEPTS order
  lex.observe(new Float32Array([
    water ? 0.85 + Math.random() * 0.1 : Math.random() * 0.2,
    hungry ? Math.random() * 0.15 : 0.8 + Math.random() * 0.15,
    Math.random(),
  ]), facts);
}

console.log("  CONCEPTS:", CONCEPTS.join(", "), "\n");
const read = lex.read();
read.forEach((m, i) => {
  console.log(`    u${i}  ${m.settled ? m.word.padEnd(10) : "—".padEnd(10)}` +
              `r=${m.r >= 0 ? "+" : ""}${m.r.toFixed(2)}   ${m.settled ? "settled" : "unsettled"}`);
});
console.log();
console.log("  positive correlation found :", read[0].settled && read[0].word === "water" && read[0].r > 0 ? "YES" : "NO");
console.log("  negative correlation found :", read[1].settled && read[1].word === "hunger" && read[1].r < 0 ? "YES" : "NO");
console.log("  noise correctly unlabelled :", !read[2].settled ? "YES" : "NO — claimed " + read[2].word);

/* ── CONCEPTS and conceptFacts must stay aligned ───────────────────── */
// A length mismatch here would not crash. It would quietly correlate every unit
// against the WRONG fact and hand back confident, meaningless labels — a
// vocabulary that looks discovered and is noise. Cheap to pin, expensive to
// notice any other way.
{
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const here = dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(join(here, "..", "web", "eden.js"), "utf8");
  const body = src.slice(src.indexOf("function conceptFacts"));
  const fn = body.slice(0, body.indexOf("\n}") + 2);
  const inner = fn.slice(fn.indexOf("return [") + 8, fn.lastIndexOf("]"));

  // Split on top-level commas, then DISCARD empty segments. Counting commas
  // alone said 11 even after a fact was deleted, because the trailing comma
  // survived — a check that cannot fail is not a check, so this was caught by
  // mutating the source and finding the test still passed.
  const parts = [];
  let depth = 0, cur = "";
  for (const ch of inner) {
    if ("([".includes(ch)) depth++;
    else if (")]".includes(ch)) depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; }
    else cur += ch;
  }
  parts.push(cur);
  const items = parts.filter((t) => t.replace(/\/\/.*$/gm, "").trim()).length;
  const label = (n, want) => console.log(
    `  ${n === want ? "ok  " : "FAIL"}  conceptFacts returns ${n}, CONCEPTS has ${want}`);
  label(items, CONCEPTS.length);
  if (items !== CONCEPTS.length) process.exitCode = 1;
}
