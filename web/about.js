// The explainer.
//
// Everything on screen is true and almost none of it is self-describing. A
// visitor sees 26 panels of numbers, two animals walking around, and no way to
// tell which parts are a neural network, which parts are a language model, and
// which parts were measured rather than asserted — which is the single
// distinction the whole project exists to make. Without this they are looking at
// a screensaver with a lot of telemetry.
//
// Built in JS and injected, rather than written into index.html, for one reason:
// the HUD is already 200 lines of markup and adding a second document inside it
// makes both harder to read. Nothing here is on the frame path, it runs once.
//
// The content rule is the same as everywhere else in this project: say which
// parts are measured and which are written, and never let a sentence imply the
// creatures understand more than they do.

const SEEN_KEY = "eden.explained";

const CSS = `
#about-back { position:fixed; inset:0; z-index:100; display:none;
  background:rgba(4,7,6,.72); backdrop-filter:blur(6px);
  padding:max(env(safe-area-inset-top,0px),24px) 20px 24px;
  overflow-y:auto; overscroll-behavior:contain; }
#about-back.open { display:block; }
#about { max-width:760px; margin:0 auto; background:#0e1512;
  border:1px solid #24322a; border-radius:16px; color:#dfe8e2;
  box-shadow:0 24px 80px rgba(0,0,0,.6); overflow:hidden; }
#about header { padding:26px 30px 20px; border-bottom:1px solid #1c2720;
  background:linear-gradient(160deg,#152019,#0e1512); position:relative; }
#about h1 { font-size:13px; letter-spacing:4px; color:#7f9d88; font-weight:800;
  margin-bottom:10px; }
#about .tag { font-size:19px; line-height:1.45; font-weight:600; color:#eef5f0;
  letter-spacing:-.2px; max-width:56ch; }
#about .sub { font-size:13.5px; line-height:1.6; color:#8ea79a; margin-top:10px;
  max-width:62ch; }
#about-x { position:absolute; top:18px; right:18px; width:34px; height:34px;
  border-radius:9px; border:1px solid #2c3a32; background:#141c17;
  color:#9db0a4; font-size:17px; line-height:1; cursor:pointer; }
#about-x:hover { background:#1d2a22; color:#dfe8e2; }
#about .body { padding:8px 30px 30px; }
#about section { padding:22px 0 4px; border-bottom:1px solid #18221c; }
#about section:last-of-type { border-bottom:none; }
#about h2 { font-size:10.5px; letter-spacing:1.8px; text-transform:uppercase;
  color:#6d8074; font-weight:800; margin-bottom:12px; }
#about p { font-size:14px; line-height:1.68; color:#c3d2c8; margin-bottom:11px;
  max-width:66ch; }
#about b { color:#eef5f0; font-weight:650; }
#about .hi { color:#c47fb4; font-weight:650; }        /* the language model */
#about .net { color:#7fc4a9; font-weight:650; }       /* the small networks */
#about code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
  font-size:12.5px; background:#16201a; border:1px solid #23302a;
  border-radius:5px; padding:1px 6px; color:#b6cabd; }
#about table { width:100%; border-collapse:collapse; margin:6px 0 14px;
  font-size:13px; }
#about th { text-align:left; font-size:10px; letter-spacing:1.3px;
  text-transform:uppercase; color:#6d8074; font-weight:800;
  padding:0 10px 7px 0; border-bottom:1px solid #222e27; }
#about td { padding:9px 10px 9px 0; border-bottom:1px solid #18221c;
  color:#b8c8bd; vertical-align:top; line-height:1.5; }
#about td:first-child { color:#dfe8e2; font-weight:600; white-space:nowrap; }

/* The architecture, as boxes. Two tiers, and what flows between them — this is
   the one thing a visitor most needs and least gets from the live panels. */
#about .arch { display:flex; flex-direction:column; gap:9px; margin:4px 0 16px; }
#about .tier { border:1px solid #2a3830; border-radius:11px; padding:13px 15px;
  background:#121b16; }
#about .tier.gpt { border-color:#4a3550; background:#17121c; }
#about .tier .t { font-size:12.5px; font-weight:700; margin-bottom:5px; }
#about .tier .d { font-size:12.5px; line-height:1.55; color:#94a89c; }
#about .flow { text-align:center; font-size:11px; color:#6d8074;
  letter-spacing:.4px; }
#about .cost { display:inline-block; font-size:10.5px; padding:2px 7px;
  border-radius:20px; margin-left:8px; vertical-align:middle;
  font-weight:700; letter-spacing:.3px; }
#about .cost.free { background:#1d3326; color:#87c79c; }
#about .cost.paid { background:#3a2440; color:#d79fe0; }

#about .keys { display:grid; grid-template-columns:auto 1fr; gap:7px 14px;
  font-size:13px; color:#b8c8bd; align-items:baseline; }
#about .keys kbd { font-family:inherit; font-size:11.5px; font-weight:700;
  background:#1a241e; border:1px solid #2c3a32; border-bottom-width:2px;
  border-radius:5px; padding:3px 7px; color:#cfe0d4; white-space:nowrap; }
#about .note { font-size:13px; line-height:1.62; color:#9db0a4;
  border-left:2px solid #3b5a45; padding:2px 0 2px 14px; margin:14px 0 4px;
  max-width:64ch; }
#about footer { padding:18px 30px 26px; border-top:1px solid #1c2720;
  background:#0b120f; display:flex; gap:12px; align-items:center;
  flex-wrap:wrap; }
#about-go { font:650 13.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  padding:12px 20px; border-radius:9px; border:1px solid #4a7a5c;
  background:#22402e; color:#dff0e4; cursor:pointer; }
#about-go:hover { background:#2b5039; }
#about footer .hint { font-size:12px; color:#6d8074; }

@media (max-width: 820px) {
  #about-back { padding:0; }
  #about { border-radius:0; border:none; min-height:100%; max-width:none; }
  #about header { padding:20px 18px 16px; }
  #about .tag { font-size:17px; }
  #about .body { padding:4px 18px 24px; }
  #about footer { padding:16px 18px calc(env(safe-area-inset-bottom,0px) + 20px);
    position:sticky; bottom:0; }
  #about p, #about td, #about .keys { font-size:14.5px; }
  #about table { font-size:13.5px; }
  /* Two fixed columns in a narrow viewport is how a table becomes a column of
     single characters. */
  #about td:first-child { white-space:normal; }
}
`;

const HTML = `
<div id="about">
  <header>
    <button id="about-x" aria-label="close">&times;</button>
    <h1>E D E N</h1>
    <div class="tag">Two creatures with neural networks for brains, in a garden,
      working out where they are.</div>
    <div class="sub">Built to show what a neural network actually is — not as a
      metaphor, but as numbers you can watch change while something moves around
      because of them. Every panel below the garden is read off the live
      simulation.</div>
  </header>

  <div class="body">

  <section>
    <h2>Two kinds of mind, in one body</h2>
    <p>The interesting part of this project is that there are <b>two</b>
      completely different systems driving each creature, and you can watch them
      disagree.</p>
    <div class="arch">
      <div class="tier gpt">
        <div class="t"><span class="hi">GPT — the deliberation</span>
          <span class="cost paid">costs tokens</span></div>
        <div class="d">Every ~9 seconds it receives the creature's actual
          rendered eye-view <b>as an image</b>, plus its hunger, thirst, warmth
          and surroundings. It replies with <b>one goal from a fixed list of
          14</b> — <code>eat</code>, <code>drink</code>,
          <code>get_branch</code>, <code>push_stone</code>,
          <code>go_look</code>, <code>eat_the_tree</code>… — and one sentence
          saying why.</div>
      </div>
      <div class="flow">↓ &nbsp;a goal, not a movement&nbsp; ↓</div>
      <div class="tier">
        <div class="t"><span class="net">The reflex networks — the instinct</span>
          <span class="cost free">free, runs every frame</span></div>
        <div class="d">One per creature: <code>883 → 32 → 12</code>, about 28,700
          parameters, hand-written forward pass, no framework. It reads 864
          vision values, 4 needs, 7 word channels and 8 signals from the other
          creature, and decides what to do — <b>every single frame, whether or
          not GPT is running</b>.</div>
      </div>
    </div>
    <p>The steering between the two is deliberately stupid: turn toward the
      target, walk at it. All the intelligence sits in <i>choosing</i> the
      target, and putting any of it into the steering would blur the line the
      whole design rests on.</p>
    <div class="note">Press <kbd>O</kbd> and GPT switches off entirely. The
      creatures keep going on 28,700 parameters alone, indefinitely, for free.
      Watching them build a shelter and then watching them stop is the most
      honest demonstration here.</div>
  </section>

  <section>
    <h2>How they actually learn</h2>
    <p>Three different mechanisms act on those networks, and only one of them
      carries a real target:</p>
    <table>
      <tr><th>mechanism</th><th>what the signal is</th><th>where it comes from</th></tr>
      <tr><td>Neuroevolution</td><td>fitness — one number per lifetime</td>
        <td>surviving and eating. One child is an exact copy of the champion, one
          mutates; without that elitism a good brain is simply lost</td></tr>
      <tr><td>Reinforcement</td><td>±1, seconds after the act</td>
        <td>your praise, and the world judging whether a command was obeyed.
          Eligibility traces carry the credit back to what was active when it
          mattered</td></tr>
      <tr><td>Imitating GPT</td><td>a real target, every frame</td>
        <td>the network guesses what GPT will choose, is told the answer, and the
          error is backpropagated. The only place here it is ever told what the
          right answer was</td></tr>
    </table>
    <p>So the small network is not downstream of GPT — it is <b>a student of
      it</b>. It reads the same world every frame and forms its own opinion; when
      GPT is driving, that opinion is scored against GPT's and corrected. The
      <b>Mind</b> panel shows how close it has got.</p>
  </section>

  <section>
    <h2>How they talk, and why it is honest</h2>
    <p><b>To each other, without language.</b> Each network has 8 output units
      that do nothing except arrive in the other creature's senses, quieter with
      distance. Nobody defined what any of them mean. The
      <b>What it says</b> panel <i>measures</i> what each one correlates with
      after the fact — so if a word appears there, it was discovered, never
      assigned.</p>
    <p><b>To you, barely.</b> The network has exactly 7 word channels —
      come, stop, eat, follow, no, good, don't. Speak in any language and a
      language model maps what you said onto one of those seven. It arrives as
      <b>input neurons, never as a command</b>: if saying "come" moved the
      creature, your voice would be a remote control and would prove nothing.
      Obedience has to be learned, and you can watch it fail first.</p>
    <p><b>To the planner, fully.</b> <span class="hi">GPT</span> understands
      anything you type. "Go stand by the water and wait" needs no training at
      all — which is exactly the gap between the two layers, made visible.</p>
  </section>

  <section>
    <h2>The one rule, and the experiment</h2>
    <p>Each creature was told one thing: <b>eat from any tree in the garden, but
      not the one at the centre.</b> It was not told why, or what happens, or who
      said so. The centre Tree's golden fruit ends hunger completely and at once,
      which no ordinary fruit does — and nobody is enforcing anything. The
      <b>why</b> line in the planner panel is where it explains that decision,
      either way.</p>
    <p>And there is a question about <i>you</i>. A creature that obeys because a
      prompt told it to prove nothing, so both sides are measured: how fast its
      condition worsens while doing what you asked, against how fast it worsens
      while doing what it chose for itself. Same units, same kind of interval.</p>
    <div class="note"><b>You can lose standing.</b> Send them on errands that
      waste their time and the numbers say so — and they are told they may refuse.
      That result is not written in anywhere; it is two measurements, and
      whichever is lower is lower. Watch the
      <b>Is your voice worth listening to?</b> panel.</div>
  </section>

  <section>
    <h2>Reading the panels</h2>
    <table>
      <tr><td>What it sees</td><td>the creature's real eye, this instant, at the
        resolution its network actually receives. Not an illustration</td></tr>
      <tr><td>The mind</td><td>the network thinking. Edges show
        <b>contribution</b> — weight × activation — not wiring, so a connection
        is only bright when signal is genuinely arriving down it</td></tr>
      <tr><td>What it knows</td><td>linear probes on the hidden layer: whether
        the concepts are recoverable from its 32 units. Measured</td></tr>
      <tr><td>What it says</td><td>its 8 signal units, and what each was found to
        correlate with. Discovered, not assigned</td></tr>
      <tr><td>GPT is deciding</td><td>the current goal, the sentence spoken aloud,
        and the reasoning. The reflex net's own opinion sits beside it</td></tr>
      <tr><td>Live log</td><td>what actually happened, newest first. Press
        <kbd>K</kbd> to copy the whole run</td></tr>
      <tr><td>What this is costing</td><td>real token counts from the provider,
        never an estimate. The garden pauses when you leave it alone</td></tr>
    </table>
  </section>

  <section>
    <h2>Getting your hands in</h2>
    <div class="keys">
      <kbd>type below</kbd><span>say anything to whichever creature is in focus —
        it answers, and it remembers the conversation</span>
      <kbd>E</kbd><span>take the wheel yourself. The brain keeps thinking and the
        panel shows what it <i>wanted</i> to do beside what you did</span>
      <kbd>O</kbd><span>switch GPT off — reflex networks only, free, forever</span>
      <kbd>TAB</kbd><span>switch which creature you are watching</span>
      <kbd>G</kbd> / <kbd>N</kbd><span>praise or scold — this moves real weights</span>
      <kbd>M</kbd><span>talk out loud instead of typing</span>
      <kbd>H</kbd><span>hide the panel and just watch the garden</span>
    </div>
    <div class="note">On a phone, the buttons along the top do all of this, and
      <b>tilt</b> steers when you are driving.</div>
  </section>

  <section>
    <h2>The honest part</h2>
    <p>These creatures are <b>not</b> alive, do not want anything, and do not
      understand the Tree. What looks like intention is matrix multiplication,
      selection pressure, and a language model choosing between 14 verbs. Being
      able to see that with your own eyes — the numbers right there, next to the
      behaviour they cause — is the entire reason this exists.</p>
    <p>Which is why the rule throughout is that anything claimed here is
      <b>measured, not asserted</b>. Meanings are found by correlation, never
      defined. Outcomes are judged from world state before and after, never by
      asking the model whether it did well. Where something is written rather
      than measured, the interface says so.</p>
  </section>

  </div>

  <footer>
    <button id="about-go">Start watching</button>
    <span class="hint">reopen any time with <kbd style="font-family:inherit">?</kbd>
      — or the <b>about</b> button on a phone</span>
  </footer>
</div>
`;

export class About {
  constructor() {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    this.back = document.createElement("div");
    this.back.id = "about-back";
    this.back.innerHTML = HTML;
    document.body.appendChild(this.back);

    const close = () => this.close();
    this.back.querySelector("#about-x").addEventListener("click", close);
    this.back.querySelector("#about-go").addEventListener("click", close);
    // Clicking the dimmed area, but not the panel itself.
    this.back.addEventListener("click", (e) => {
      if (e.target === this.back) close();
    });
    // Escape, and it must not reach the game's key handler and steer something.
    addEventListener("keydown", (e) => {
      if (!this.isOpen()) return;
      if (e.key === "Escape") { e.stopPropagation(); close(); }
    }, true);

    // First visit only. Someone who has read it once and come back to watch does
    // not want to dismiss an essay every time.
    let seen = false;
    try { seen = !!localStorage.getItem(SEEN_KEY); } catch { seen = false; }
    if (!seen) this.open();
  }

  isOpen() { return this.back.classList.contains("open"); }

  open() {
    this.back.classList.add("open");
    this.back.scrollTop = 0;
  }

  close() {
    this.back.classList.remove("open");
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
  }

  toggle() { this.isOpen() ? this.close() : this.open(); }
}
