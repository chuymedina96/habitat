// Can the creature SEE the things that matter?
//
// This exists because greyscale vision made red fruit invisible against green
// grass — luma 0.445 vs 0.459, a separation of 0.0135, which is noise. The most
// important object in the world could not be perceived by the creature looking
// for it, and no amount of evolution finds what the senses do not carry.
//
// Nothing else would have caught it. The code was correct, the module loaded,
// the diagram drew, fitness simply never rose and it looked like slow learning.

const PALETTE = {
  grass:        [92, 138, 72],
  redFruit:     [214, 72, 62],
  water:        [47, 127, 168],
  treeLeaves:   [74, 126, 66],
  goldenFruit:  [240, 192, 64],
  rock:         [124, 117, 104],
};

// The two channels habitat.js actually feeds the brain.
const redGreen  = ([r, g]) => (r - g) / 255;
const blueYellow = ([r, g, b]) => (b / 255) - ((r / 255) + (g / 255)) * 0.5;

// How far apart two things look, across both channels.
const separation = (a, b) => Math.hypot(
  redGreen(PALETTE[a]) - redGreen(PALETTE[b]),
  blueYellow(PALETTE[a]) - blueYellow(PALETTE[b]));

// Below this a difference is lost in the noise of a downsampled 24x18 buffer.
const FLOOR = 0.12;

const mustSee = [
  ["redFruit",    "grass",      "food against the ground"],
  ["water",       "grass",      "water against the ground"],
  ["goldenFruit", "grass",      "the Tree against the ground"],
  ["goldenFruit", "redFruit",   "the off-limits fruit from ordinary fruit"],
  ["water",       "treeLeaves", "water from foliage"],
];

let bad = 0;
console.log("  PERCEPTUAL SEPARATION  (floor " + FLOOR + ")\n");
for (const [a, b, what] of mustSee) {
  const d = separation(a, b);
  const ok = d >= FLOOR;
  if (!ok) bad++;
  console.log(`    ${ok ? "ok  " : "FAIL"}  ${d.toFixed(3)}  ${what}`);
}
console.log();
console.log(bad ? `  ${bad} thing(s) invisible — evolution cannot learn what it cannot perceive`
                : "  everything that matters is perceptible");
process.exit(bad ? 1 : 0);
