// Does the record tell the truth about learning?
//
// This is the file that answers "when did they start learning", so it is the one
// place in the project most able to manufacture a result. A statistic that says
// "learning began at generation 11" is believed, printed, and repeated — and if
// the arithmetic is wrong nobody can tell from the outside, because the number
// looks exactly as confident either way.
//
// learningOnset was wrong TWICE before this file existed, and both wrong versions
// produced plausible numbers. Taking the largest lift reported the steepest part
// of a climb rather than where it began. Taking the earliest qualifying split was
// worse: with a flat start and a later rise, an early split has the whole rise in
// its "after" window, so it announced an onset several generations before anything
// changed at all.
//
// So the cases that matter most here are the NEGATIVE ones. A flat run and a
// single spike must both report null, because null is a real finding about what
// 28,700 parameters can learn — and a statistic that cannot say "nothing happened"
// cannot be trusted when it says something did.

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { Recorder } = await import("../web/record.js");

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};
const run = (vals) => {
  const r = new Recorder();
  r.clear();
  vals.forEach((v, i) => r.generation({ gen: i + 1, agreement: v, planned: true }));
  return r;
};
const flat = (n, v) => Array.from({ length: n }, () => v);
const ramp = (n, from, step) => Array.from({ length: n }, (_, i) => from + i * step);

console.log("\n  IT MUST BE ABLE TO SAY NOTHING HAPPENED\n");

ok("a flat run reports no onset", run(flat(25, 0.30)).learningOnset() === null);
// Noise around a flat mean is the commonest real shape and must not read as a rise.
ok("a noisy but flat run reports no onset",
   run(flat(30, 0).map(() => 0.30 + (Math.random() - 0.5) * 0.02))
     .learningOnset() === null);
// One lucky generation is not learning, and a series that goes up and comes back
// has demonstrated the opposite of learning.
ok("a single spike that falls back is not learning",
   run([...flat(10, 0.30), 0.75, ...flat(14, 0.30)]).learningOnset() === null);
ok("a brief plateau that collapses is not learning",
   run([...flat(8, 0.30), ...flat(4, 0.55), ...flat(14, 0.29)])
     .learningOnset() === null);
// Already competent is not the same as having improved.
ok("a run that starts high and stays flat reports no onset",
   run(flat(25, 0.88)).learningOnset() === null);
ok("a DECLINING run reports no onset", run(ramp(25, 0.80, -0.02)).learningOnset() === null);
ok("too few generations reports no onset", run(flat(6, 0.3)).learningOnset() === null);

console.log("\n  AND IT MUST FIND A REAL RISE, NEAR WHERE IT BEGAN\n");

{
  // Flat for 10, then climbing. The honest answer is "about 11" — not 6, which is
  // what a moving split reported, and not 18, which is what largest-lift reported.
  const r = run([...flat(10, 0.30), ...ramp(12, 0.33, 0.03)]);
  const o = r.learningOnset();
  ok("a flat-then-rising run finds an onset", o !== null);
  ok(`and it lands near where the rise began (got ${o?.at})`,
     o && o.at >= 10 && o.at <= 14);
  ok("it reports the baseline it measured against", o && o.before < 0.35);
  ok("and where it ended up", o && o.after > o.before);
}
{
  const r = run(ramp(25, 0.20, 0.028));
  ok("a run rising from the start finds an early onset",
     (r.learningOnset()?.at ?? 99) <= 10);
}
{
  // A step change is the cleanest possible signal and must be caught exactly.
  const r = run([...flat(8, 0.25), ...flat(16, 0.60)]);
  const o = r.learningOnset();
  ok(`a step change is caught at the step (got ${o?.at})`, o && o.at >= 8 && o.at <= 10);
}

console.log("\n  MILESTONES RECORD THE FIRST TIME, WITH CONTEXT\n");
{
  const r = new Recorder(); r.clear();
  const first = r.milestone("stone", "", { gen: 13, agreement: 0.39 });
  const again = r.milestone("stone", "", { gen: 14, agreement: 0.41 });
  ok("the first occurrence reports that it was first", first === true);
  ok("a repeat does not", again === false);
  ok("and a repeat does not overwrite the first generation",
     r.marks[0].g === 13);
  ok("repeats are counted instead", r.marks[0].n === 2);
  ok("the imitation figure at that moment is kept", r.marks[0].ag === 0.39);
  // This is the whole value of a milestone: not that it happened, but when, and
  // what the network was like then.
  ok("only one row per kind", r.marks.filter((m) => m.kind === "stone").length === 1);
}

console.log("\n  THE EXPORT IS READABLE BY SOMETHING ELSE\n");
{
  const r = run([...flat(6, 0.3), ...ramp(10, 0.35, 0.03)]);
  r.milestone("SHELTER COMPLETE", "3 stones + 6 branches", { gen: 9, agreement: 0.5 });
  const csv = r.asCSV();
  const lines = csv.split("\n");
  const header = lines.find((l) => l.startsWith("generation,"));
  ok("there is a header row", !!header);
  const cols = header.split(",").length;
  const data = lines.filter((l) => /^\d/.test(l));
  ok("every data row has the same column count",
     data.length > 0 && data.every((l) => l.split(",").length === cols));
  ok("the row count matches what was recorded", data.length === r.gens.length);
  ok("milestones ride along as comments",
     lines.some((l) => l.startsWith("#") && l.includes("SHELTER COMPLETE")));
  ok("and the onset finding is stated in the header comments",
     lines.some((l) => l.startsWith("#") && /imitation rose|no sustained rise/.test(l)));
  // A flat run's export has to say so, not just omit it.
  ok("a flat run's export says no rise was detected",
     run(flat(25, 0.3)).asCSV().includes("no sustained rise"));
}

console.log("\n  BOUNDED, SO A LONG RUN COSTS NOTHING\n");
{
  const r = new Recorder(); r.clear();
  for (let g = 1; g <= 900; g++) r.generation({ gen: g, agreement: 0.5, planned: true });
  ok("generations are capped", r.gens.length <= 600);
  ok("and the newest are the ones kept",
     r.gens[r.gens.length - 1].g === 900);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
