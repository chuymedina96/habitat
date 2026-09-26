// Tilt steering, pinned.
//
// This is the one part of the mobile work that cannot be checked by looking at
// it on this machine: it is trigonometry against a sensor no laptop has, and
// every failure mode produces a phone that steers wrongly rather than a page
// that looks broken. Getting the landscape axis swap backwards, or measuring the
// deadzone from zero instead of from where the phone is actually being held,
// both yield a creature that turns hard left forever — and both are invisible
// until somebody picks up a real device.

import { tiltToTurn, isTouch } from "../web/touch.js";

let pass = 0, fail = 0;
const ok = (name, cond) => {
  if (cond) { pass++; console.log(`    ok    ${name}`); }
  else { fail++; console.log(`    FAIL  ${name}`); }
};
const near = (a, b, eps = 0.02) => Math.abs(a - b) < eps;

console.log("\n  A PHONE HELD STILL DOES NOT STEER\n");

ok("flat and level is dead centre", tiltToTurn(0, 0, 0, 0) === 0);
// Nobody reads a phone flat. Measuring the deadzone from zero rather than from
// the calibrated rest angle is what turns "held comfortably" into "hard left".
ok("held at 40 degrees, calibrated there, is still centre",
   tiltToTurn(40, 0, 0, 40) === 0);
ok("and at -35, calibrated there", tiltToTurn(-35, 0, 0, -35) === 0);
ok("a small wobble inside the deadzone is ignored",
   tiltToTurn(43, 0, 0, 40) === 0);
ok("just past the deadzone starts to register",
   tiltToTurn(48, 0, 0, 40) > 0);

console.log("\n  LEANING STEERS, PROPORTIONALLY\n");

ok("lean right gives positive turn", tiltToTurn(20, 0, 0, 0) > 0);
ok("lean left gives negative turn", tiltToTurn(-20, 0, 0, 0) < 0);
ok("and they are symmetric",
   near(tiltToTurn(20, 0, 0, 0), -tiltToTurn(-20, 0, 0, 0)));
ok("further is more", tiltToTurn(30, 0, 0, 0) > tiltToTurn(15, 0, 0, 0));
// A sensor glitch or a phone turned right over must not produce a number the
// physics code has to defend itself against.
ok("never exceeds +1", tiltToTurn(400, 0, 0, 0) === 1);
ok("never exceeds -1", tiltToTurn(-400, 0, 0, 0) === -1);
ok("full deflection is reached by a comfortable lean, not a flip",
   tiltToTurn(34, 0, 0, 0) === 1);

console.log("\n  ROTATING THE PHONE SWAPS THE AXIS\n");

// In landscape, sideways across the SCREEN is beta, not gamma. Reading gamma
// regardless is the bug where nodding the phone steers it.
ok("landscape reads beta, not gamma", tiltToTurn(0, 20, 90, 0) > 0);
ok("landscape ignores gamma entirely", tiltToTurn(60, 0, 90, 0) === 0);
ok("portrait ignores beta entirely", tiltToTurn(0, 60, 0, 0) === 0);
// 270 is the other landscape, and it runs the opposite way. Getting this wrong
// means the controls invert when you rotate the phone the other way.
ok("the two landscapes steer in opposite senses",
   Math.sign(tiltToTurn(0, 20, 90, 0)) === -Math.sign(tiltToTurn(0, 20, 270, 0)));
ok("upside-down portrait is inverted too",
   Math.sign(tiltToTurn(20, 0, 0, 0)) === -Math.sign(tiltToTurn(20, 0, 180, 0)));

console.log("\n  DESKTOP IS LEFT ALONE\n");

// No matchMedia in node, and a laptop with a touchscreen reports a fine pointer
// and hover — neither must get a control bar it has no use for.
ok("isTouch() is false with no matchMedia", isTouch() === false);
{
  const saved = globalThis.window;
  globalThis.window = { matchMedia: (q) => ({ matches: q.includes("coarse") }) };
  ok("coarse pointer alone is not enough — a touchscreen laptop still hovers",
     isTouch() === false);
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  ok("coarse pointer and no hover together is a phone", isTouch() === true);
  globalThis.window = saved;
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
