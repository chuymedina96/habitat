// The dashboard's arithmetic, and the one rule it must not break.
//
// Colour follows the ENTITY, never its row. A reader who learned "the 915 run is
// blue" is misled if deselecting some other run repaints it — and the obvious
// implementation, colour by array index after filtering, breaks exactly that. It
// breaks silently, only with more than one series on screen, and a screenshot of a
// single state looks correct either way. That is the definition of a bug worth a test.

import { Slots, niceTicks, voicePoints, shelterPoints } from "../web/dashcore.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};

console.log("\n  A RUN KEEPS ITS COLOUR\n");
{
  const s = new Slots(3);
  s.claim("a"); s.claim("b"); s.claim("c");
  ok("slots are handed out in order",
     s.indexOf("a") === 0 && s.indexOf("b") === 1 && s.indexOf("c") === 2);

  // The whole point. Removing the middle run must not shuffle the others.
  const before = [s.indexOf("a"), s.indexOf("c")];
  s.release("b");
  ok("releasing one leaves the others' colours untouched",
     s.indexOf("a") === before[0] && s.indexOf("c") === before[1]);
  ok("and the freed slot is reused, not appended",
     (s.claim("d"), s.indexOf("d") === 1));
  ok("the returning run does not steal an occupied slot",
     s.indexOf("a") === 0 && s.indexOf("c") === 2);

  // Re-selecting something already shown is a no-op, not a re-roll.
  const was = s.indexOf("a");
  s.claim("a");
  ok("re-claiming an existing run changes nothing", s.indexOf("a") === was);
}

console.log("\n  THREE AT A TIME, AND IT SAYS SO\n");
{
  const s = new Slots(3);
  ok("claims succeed up to the cap",
     s.claim("a") && s.claim("b") && s.claim("c"));
  ok("and fail past it", s.claim("d") === false);
  ok("the fourth run is not silently assigned a colour",
     s.indexOf("d") === undefined);
  ok("full() reports the cap", s.full() === true);
  ok("toggle says 'full' rather than failing quietly", s.toggle("d") === "full");
  s.release("a");
  ok("space reopens after a release", s.full() === false);
  ok("and the next claim takes the freed index",
     (s.claim("e"), s.indexOf("e") === 0));
}

console.log("\n  TOGGLE REPORTS WHAT HAPPENED\n");
{
  const s = new Slots(3);
  ok("first toggle claims", s.toggle("x") === "claimed");
  ok("second releases", s.toggle("x") === "released");
  ok("and it is really gone", s.has("x") === false);
  ok("ids() lists only what is selected",
     (s.claim("p"), s.claim("q"), s.ids().join(",") === "p,q"));
}

console.log("\n  AXIS TICKS STAY READABLE AND FINITE\n");
{
  const t = niceTicks(0, 1, 4);
  ok("a 0-1 range gives round ticks", t.every((v) => Math.abs(v * 4 % 1) < 1e-9));
  ok("and spans the range", t[0] >= 0 && t[t.length - 1] <= 1.0000001);
  ok("a wide range still gives few ticks", niceTicks(0, 9000, 4).length <= 6);
  // A run that has just started is the normal degenerate case, not an edge case.
  ok("a zero-width range does not hang", niceTicks(5, 5, 4).length === 1);
  ok("a reversed range does not hang", niceTicks(10, 2, 4).length === 1);
  ok("n of zero does not divide by it", niceTicks(0, 1, 0).length === 1);
  ok("NaN in gives one tick out, not a hang",
     niceTicks(NaN, 1, 4).length === 1 && niceTicks(0, Infinity, 4).length === 1);
  // The guard that matters: never an unbounded loop whatever the inputs.
  ok("a pathological range is still bounded",
     niceTicks(0, 1e-12, 4).length <= 41);
  ok("negatives work, for the voice chart",
     niceTicks(-0.02, 0.02, 4).some((v) => v < 0)
     && niceTicks(-0.02, 0.02, 4).some((v) => v > 0));
}

console.log("\n  THE VOICE READING IS NOT INVERTED\n");
{
  // Both numbers are condition-drift where LOWER is better, so own − voice must be
  // POSITIVE when the voice helped. Getting this backwards would put "listening
  // helped" below the zero line and invert the only reading the chart has — and it
  // would look entirely plausible.
  const helped = voicePoints([{ generation: 4, voice_rate: 0.010, own_rate: 0.018 }]);
  ok("a helpful voice plots above zero", helped[0].y > 0);
  const cost = voicePoints([{ generation: 5, voice_rate: 0.030, own_rate: 0.012 }]);
  ok("a costly voice plots below zero", cost[0].y < 0);
  ok("and the magnitude is the real difference",
     Math.abs(helped[0].y - 0.008) < 1e-9);
  ok("rows with a missing side are dropped, not zeroed",
     voicePoints([{ generation: 1, voice_rate: null, own_rate: 0.01 },
                  { generation: 2, voice_rate: 0.01, own_rate: null }]).length === 0);
  ok("nothing in gives nothing out", voicePoints(null).length === 0);
}

console.log("\n  SHELTER IS INDEXED, SO BOTH FIT ONE AXIS\n");
{
  // Stones are out of 3 and branches out of 6. Plotting the raw counts together
  // would need two scales, which is the single worst chart mistake there is.
  const rows = [{ generation: 1, stones: 0, branches: 0 },
                { generation: 2, stones: 3, branches: 3 },
                { generation: 3, stones: 3, branches: 6 }];
  const st = shelterPoints(rows, "stones", 3);
  const br = shelterPoints(rows, "branches", 6);
  ok("full stones reads as 1.0", st[1].y === 1);
  ok("half the branches reads as 0.5", br[1].y === 0.5);
  ok("both end at 1.0 when finished", st[2].y === 1 && br[2].y === 1);
  ok("and both live on the same 0-1 scale",
     [...st, ...br].every((p) => p.y >= 0 && p.y <= 1));
  ok("an over-count is clamped rather than overflowing the axis",
     shelterPoints([{ generation: 1, stones: 9 }], "stones", 3)[0].y === 1);
  ok("a missing field is zero, not NaN",
     shelterPoints([{ generation: 1 }], "stones", 3)[0].y === 0);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
