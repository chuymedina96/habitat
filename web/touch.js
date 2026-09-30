// Hands, for a device that has none of the ones this was built for.
//
// Everything about the controls assumed a keyboard and a mouse with pointer
// lock. On a phone that is not a degraded experience, it is no experience: you
// could load the garden, watch two creatures wander, and not reach a single one
// of TAB, E, M, G, N, H or O. The text box worked, which made it the only way in.
//
// Three separate problems live here, and only the first is about layout:
//
//   1. no keys        every discrete action needs something to touch
//   2. no pointer lock  looking around needs a different verb entirely
//   3. no mouse       steering needs an analogue axis from somewhere
//
// Tilt answers 2 and 3 at once, which is why it is worth the permission prompt.
// A phone held in the hand already has a continuous, two-axis, zero-latency
// input that nothing else on screen has to make room for — and unlike a virtual
// joystick it does not cover up the thing you are trying to watch.

/**
 * Tilt, in degrees, mapped to a steering axis in -1..1.
 *
 * Pure, and exported, because this is the part that is easy to get subtly wrong
 * and impossible to check by hand on a laptop. Every argument is a number and
 * the result is a number, so it can be pinned in a test.
 *
 * @param {number} gamma  left-right tilt from DeviceOrientationEvent
 * @param {number} beta   front-back tilt, used when the device is on its side
 * @param {number} angle  screen.orientation.angle — 0/180 portrait, 90/270 landscape
 * @param {number} neutral the tilt captured when the feature was switched on
 * @param {number} dead   degrees of slack around neutral
 * @param {number} span   degrees from neutral to full deflection
 */
export function tiltToTurn(gamma, beta, angle, neutral = 0, dead = 5, span = 28) {
  // In landscape the axes swap: what was left-right across the SCREEN is now
  // beta, and at 270° it runs backwards. Reading gamma regardless is why a
  // tilted phone in landscape steers when you nod it.
  let raw = (angle === 90 || angle === 270) ? beta : gamma;
  if (angle === 270) raw = -raw;
  if (angle === 180) raw = -raw;

  const off = raw - neutral;
  // A deadzone around NEUTRAL, not around zero. Nobody holds a phone flat, so
  // zeroing on the raw value would mean permanent hard-left for a person
  // reading at a comfortable angle.
  if (Math.abs(off) < dead) return 0;
  const past = off > 0 ? off - dead : off + dead;
  return Math.max(-1, Math.min(1, past / span));
}

/** Is this a touch device that needs any of this? */
export function isTouch() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  // Coarse pointer AND no hover is the pair that identifies a phone or tablet
  // without lying about a laptop with a touchscreen, which has both.
  return window.matchMedia("(pointer: coarse)").matches
      && window.matchMedia("(hover: none)").matches;
}

export class Mobile {
  /**
   * @param {object} on callbacks for the discrete actions, named after the keys
   *   they stand in for, so the mapping stays obvious from the call site.
   */
  constructor(on = {}) {
    this.on = on;
    this.active = isTouch();
    // Analogue state, read by the frame loop exactly where the keyboard is read.
    this.forward = 0;
    this.turn = 0;
    this.eat = 0;

    this.tilting = false;
    this.neutral = 0;
    this.tiltStatus = "";
    this.gamma = 0; this.beta = 0;

    if (!this.active) return;
    this.build();
    this.listen();
  }

  // ── the buttons ──────────────────────────────────────────────────────
  //
  // Built in JS rather than written into index.html so a desktop visitor never
  // downloads or renders a control bar that would only be in the way.
  build() {
    const bar = document.createElement("div");
    bar.id = "touchbar";
    const mk = (label, key, kind = "") => {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = "tb" + (kind ? " " + kind : "");
      b.dataset.key = key;
      // pointerdown, not click: click waits to rule out a double-tap and the
      // delay is plainly felt on a control you expect to be instant.
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.fire(key, b);
      });
      bar.appendChild(b);
      return b;
    };
    this.btn = {
      tilt:   mk("tilt", "tilt"),
      drive:  mk("drive", "KeyE"),
      swap:   mk("swap", "Tab"),
      mic:    mk("mic", "KeyM"),
      good:   mk("good", "KeyG", "good"),
      no:     mk("no", "KeyN", "bad"),
      panel:  mk("panel", "KeyH"),
      look:   mk("1st/3rd", "KeyC"),
      feed:   mk("feed", "KeyY"),
      // Last, so a thumb reaching for it does not sit over the action buttons —
      // and present at all, because on a phone there is no ? key to press.
      about:  mk("about", "about"),
    };
    document.body.appendChild(bar);

    // Held pads, only useful while you are driving a creature yourself, so they
    // stay hidden until you are.
    const pads = document.createElement("div");
    pads.id = "touchpads";
    pads.hidden = true;
    const hold = (label, set) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.className = "pad";
      const down = (e) => { e.preventDefault(); set(1); b.classList.add("on"); };
      const up = (e) => { e.preventDefault(); set(0); b.classList.remove("on"); };
      b.addEventListener("pointerdown", down);
      // Both, and on the button rather than the document: a finger that slides
      // off a button still has to release it, and pointercancel is what actually
      // fires when the browser takes over for a scroll.
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      b.addEventListener("pointerleave", up);
      pads.appendChild(b);
      return b;
    };
    hold("▲ walk", (v) => { this.forward = v; });
    hold("eat", (v) => { this.eat = v; });
    document.body.appendChild(pads);
    this.pads = pads;
  }

  /** Show or hide the walk/eat pads. Called by the host when `driving` flips. */
  setDriving(on) {
    if (this.pads) this.pads.hidden = !on;
    if (!on) { this.forward = 0; this.eat = 0; }
    this.btn?.drive.classList.toggle("on", !!on);
  }

  fire(key, btn) {
    if (key === "tilt") return this.toggleTilt();
    this.on[key]?.();
    // A tap with no visible consequence reads as a dead button, and several of
    // these change something far away in a panel the thumb is covering.
    btn.classList.add("hit");
    setTimeout(() => btn.classList.remove("hit"), 160);
  }

  // ── tilt ─────────────────────────────────────────────────────────────
  async toggleTilt() {
    if (this.tilting) {
      this.tilting = false;
      this.turn = 0;
      this.btn.tilt.classList.remove("on");
      this.tiltStatus = "";
      return;
    }
    // iOS 13+ gates orientation behind an explicit grant, and the request only
    // counts inside a user gesture — which is why this lives on a button press
    // and cannot be switched on for you at load.
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) {
      this.tiltStatus = "this device reports no tilt sensor";
      this.on.status?.(this.tiltStatus);
      return;
    }
    if (typeof DOE.requestPermission === "function") {
      let res;
      try { res = await DOE.requestPermission(); }
      catch { res = "denied"; }
      if (res !== "granted") {
        this.tiltStatus = "tilt was blocked — allow motion access in Settings";
        this.on.status?.(this.tiltStatus);
        return;
      }
    }
    // Calibrate to however the phone is being held right now, so switching it on
    // never yanks the view sideways.
    this.neutral = this.rawAxis();
    this.tilting = true;
    this.btn.tilt.classList.add("on");
    this.tiltStatus = "tilt on — lean to turn, tap tilt again to stop";
    this.on.status?.(this.tiltStatus);
  }

  rawAxis() {
    const a = this.screenAngle();
    let raw = (a === 90 || a === 270) ? this.beta : this.gamma;
    if (a === 270 || a === 180) raw = -raw;
    return raw;
  }

  screenAngle() {
    return (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  }

  listen() {
    addEventListener("deviceorientation", (e) => {
      this.gamma = e.gamma || 0;
      this.beta = e.beta || 0;
      if (!this.tilting) return;
      this.turn = tiltToTurn(this.gamma, this.beta, this.screenAngle(),
                             this.neutral);
    });
    // Rotating the phone changes which axis means "sideways", so the calibration
    // taken in portrait is meaningless in landscape.
    addEventListener("orientationchange", () => {
      if (this.tilting) setTimeout(() => { this.neutral = this.rawAxis(); }, 250);
    });
  }

  /** One line for the HUD, or "" when there is nothing to say. */
  statusLine() {
    return this.tilting
      ? `tilt steering · ${this.turn >= 0 ? "right" : "left"} ${Math.abs(this.turn).toFixed(2)}`
      : this.tiltStatus;
  }
}
