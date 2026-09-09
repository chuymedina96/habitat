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
