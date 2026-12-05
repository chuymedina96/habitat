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

// Versioned on purpose.
//
// This was "eden.explained", so everybody who had dismissed the first version
// never saw the rewrite — the flag recorded that they had read SOMETHING, and the
// something had since changed completely. Bumping the suffix shows a materially
// new explainer once, and only once. It is not for tweaks.
const SEEN_KEY = "eden.explained.v2";

const CSS = `
/* Animated with visibility + opacity rather than display, because display is not
   an animatable property — toggling it means the transition never runs at all,
   which is the usual reason a modal "has a fade" that nobody has ever seen.
   visibility IS transitionable in the sense that matters: it flips at the END of
   the out transition, so the panel stays clickable while it fades and stops
   existing for the pointer once it is gone. */
#about-back { position:fixed; inset:0; z-index:100;
  visibility:hidden; opacity:0;
  background:rgba(4,7,6,0); backdrop-filter:blur(0px);
  padding:max(env(safe-area-inset-top,0px),24px) 20px 24px;
  overflow-y:auto; overscroll-behavior:contain;
  transition:opacity .28s ease, background .34s ease,
             backdrop-filter .34s ease, visibility 0s linear .28s; }
#about-back.open { visibility:visible; opacity:1;
  background:rgba(4,7,6,.74); backdrop-filter:blur(7px);
  transition:opacity .22s ease, background .3s ease,
             backdrop-filter .3s ease, visibility 0s; }

#about { max-width:760px; margin:0 auto; background:#0e1512;
  border:1px solid #24322a; border-radius:16px; color:#dfe8e2;
  box-shadow:0 24px 80px rgba(0,0,0,.6); overflow:hidden;
  /* Rises and settles. The slight scale is what separates "a thing arrived" from
     "a thing was switched on", and 0.97 is small enough not to read as a zoom. */
  transform:translateY(14px) scale(.985); opacity:.4;
  transition:transform .34s cubic-bezier(.16,.84,.34,1), opacity .26s ease; }
#about-back.open #about { transform:none; opacity:1; }

/* Sections arrive just behind the panel, so the eye lands on the headline first
   and the body assembles under it. Six steps is enough to read as motion and few
   enough that the last one is not a wait. */
#about section { opacity:0; transform:translateY(9px);
  transition:opacity .3s ease, transform .3s ease; }
#about-back.open section { opacity:1; transform:none; }
#about-back.open section:nth-of-type(1) { transition-delay:.06s; }
#about-back.open section:nth-of-type(2) { transition-delay:.10s; }
#about-back.open section:nth-of-type(3) { transition-delay:.14s; }
#about-back.open section:nth-of-type(4) { transition-delay:.18s; }
#about-back.open section:nth-of-type(5) { transition-delay:.22s; }
#about-back.open section:nth-of-type(6) { transition-delay:.26s; }
#about-back.open section:nth-of-type(7) { transition-delay:.30s; }
#about-back.open section:nth-of-type(8) { transition-delay:.33s; }
#about-back.open section:nth-of-type(n+9) { transition-delay:.36s; }

/* Anyone who has asked not to be animated has asked for a reason, and a modal
   that ignores it can cause real harm to people with vestibular disorders. */
@media (prefers-reduced-motion: reduce) {
  #about-back, #about, #about section {
    transition-duration:.01ms !important; transition-delay:0s !important;
    transform:none !important; }
}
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
#about section { padding:22px 0 4px; border-bottom:1px solid #18221c;
  will-change:opacity, transform; }
#about section:last-of-type { border-bottom:none; }
#about h2 { font-size:10.5px; letter-spacing:1.8px; text-transform:uppercase;
  color:#6d8074; font-weight:800; margin-bottom:12px; }
#about p { font-size:14px; line-height:1.68; color:#c3d2c8; margin-bottom:11px;
  max-width:66ch; }
#about b { color:#eef5f0; font-weight:650; }
#about .hi { color:#c47fb4; font-weight:650; }        /* the language model */
#about .net { color:#7fc4a9; font-weight:650; }       /* the small networks */
#about kbd { font-family:inherit; font-size:11.5px; font-weight:700;
  background:#1a241e; border:1px solid #2c3a32; border-bottom-width:2px;
  border-radius:5px; padding:2px 6px; color:#cfe0d4; white-space:nowrap; }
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
/* A worked example, stepped. This is the thing that makes the architecture land:
   one real decision, start to finish, with the numbers that caused it. */
#about .walk { margin:6px 0 14px; border:1px solid #23302a; border-radius:11px;
  overflow:hidden; background:#101813; }
#about .walk .step { display:grid; grid-template-columns:26px 1fr; gap:12px;
  padding:12px 15px; border-bottom:1px solid #1a241e; font-size:13px;
  line-height:1.58; color:#b8c8bd; }
#about .walk .step:last-child { border-bottom:none; }
#about .walk .n { width:22px; height:22px; border-radius:50%; font-size:11px;
  font-weight:800; display:grid; place-items:center; background:#1d2a22;
  color:#8fa896; margin-top:1px; }
#about .walk .step.gpt { background:#150f1a; }
#about .walk .step.gpt .n { background:#33234012; background:#33203d; color:#c99fd6; }
#about .walk .step.net { background:#0f1a15; }
#about .walk .step.net .n { background:#1b3327; color:#87c79c; }
#about .walk em { color:#dfe8e2; font-style:normal; font-weight:600; }

/* An everyday parallel, set apart so it never reads as a claim about the code. */
#about .like { font-size:13px; line-height:1.62; color:#94a89c;
  background:#121b16; border:1px solid #1f2b24; border-radius:9px;
  padding:11px 14px; margin:4px 0 14px; max-width:64ch; }
#about .like b { color:#bdcdc2; }

#about .try { counter-reset:t; }
#about .try .t { display:grid; grid-template-columns:auto 1fr; gap:13px;
  padding:11px 0; border-bottom:1px solid #18221c; align-items:baseline; }
#about .try .t:last-child { border-bottom:none; }
#about .try .t > kbd { font-family:inherit; font-size:11.5px; font-weight:700;
  background:#1a241e; border:1px solid #2c3a32; border-bottom-width:2px;
  border-radius:5px; padding:4px 8px; color:#cfe0d4; white-space:nowrap; }
#about .try .t div { font-size:13.5px; line-height:1.6; color:#b8c8bd; }
#about .try .t b { display:block; color:#eef5f0; margin-bottom:2px; }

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
    <h1>H A B I T A T</h1>
    <div class="tag">Two creatures with neural networks for brains, in a garden,
      working out where they are.</div>
    <div class="sub">Everything below the garden is read off the live simulation.
      Nothing is a mock-up, and nothing is a recording. When a creature turns, you
      can point at the number that made it turn.</div>
  </header>

  <div class="body">

  <section>
    <h2>Start here</h2>
    <p>Two creatures live in this garden. Neither was programmed with what to do.
      Each has to find food and water or it dies, and each has a small
      <b>neural network</b> for a brain — which in practice means about 29,700
      numbers that turn what its eyes see into how its legs move.</p>
    <p>They were told exactly one thing, and nothing else: <b>eat from any tree
      here, except the one in the middle.</b></p>
    <div class="like">A neural network is not a brain and not a program. It is
      closer to <b>a very large volume knob with 29,700 dials on it.</b> Light
      goes in one end, movement comes out the other, and learning means
      <b>nudging the dials</b> until useful things happen. The
      <b>Mind</b> panel is those dials, live — bright where signal is flowing.</div>
  </section>

  <section>
    <h2>Two kinds of mind, in one body</h2>
    <p>The interesting part of this project is that there are <b>two</b>
      completely different systems driving each creature, and you can watch them
      disagree.</p>
    <div class="arch">
      <div class="tier gpt">
        <div class="t"><span class="hi">The planner — the deliberation</span>
          <span class="cost paid">costs tokens</span></div>
        <div class="d"><b class="modelname">a large language model</b> —
          whichever one the server is configured with. Whenever something
          changes — a need gets urgent, rain starts, you speak — and at most every
          ~9 seconds, it receives the creature's actual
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
        <div class="d">One per creature: <code>915 → 32 → 12</code>, about 29,700
          parameters, hand-written forward pass, no framework. It reads 864
          vision values, 4 needs, 7 word channels, 8 signals from the other
          creature — and <b>32 values that are its own thoughts from the previous
          frame</b>. It decides what to do <b>every single frame, whether or not
          the planner is running</b>.</div>
      </div>
    </div>
    <div class="like">This split is the one your own head runs on every time you
      drive. <b>Deciding to go to the shop</b> is slow, deliberate and
      occasional — that is the planner. <b>Staying in your lane</b> is fast, automatic
      and constant, and you are not really thinking about it — that is the small
      network. Neither could do the other's job well.</div>
    <p>The steering between the two is deliberately stupid: turn toward the
      target, walk at it. All the intelligence sits in <i>choosing</i> the
      target, and putting any of it into the steering would blur the line the
      whole design rests on.</p>
    <div class="note">Press <kbd>O</kbd> and the planner switches off entirely. The
      creatures keep going on 29,700 parameters alone, indefinitely, for free.
      Watching them build a shelter and then watching them stop is the most
      honest demonstration here.</div>
  </section>

  <section>
    <h2>One decision, start to finish</h2>
    <p>This is what happens in a single cycle, and every step of it is visible in
      a panel while it runs:</p>
    <div class="walk">
      <div class="step"><span class="n">1</span><div>Atlas's hunger reaches
        <em>0.81</em>. You can watch that bar fill.</div></div>
      <div class="step"><span class="n">2</span><div>His eye renders the garden at
        <em>24×18 pixels</em> — genuinely all he can see. There is a red smear on
        the left. <em>See it in the <b>What it sees</b> panel.</em></div></div>
      <div class="step gpt"><span class="n">3</span><div>That image and those
        numbers go to <em class="modelname">the planner</em>, which answers:
        <em>goal: eat · why: "hunger 0.81, fruit 4m to the left"</em>.</div></div>
      <div class="step"><span class="n">4</span><div>The steering turns him left
        and walks. Nothing clever — just "face the target".</div></div>
      <div class="step net"><span class="n">5</span><div>Meanwhile the
        <em>small network</em> read the same frame and wanted to turn
        <em>right</em>. It was wrong, it is told so, and its dials move a
        fraction toward the answer. <em>That is the only place it is ever told
        what the right answer was.</em></div></div>
      <div class="step"><span class="n">6</span><div>He eats. Hunger drops to
        <em>0.12</em>. The goal is scored <em>worked</em>, and
        <code>eat: worked 5 of 5 times</code> goes into what he has learned.</div></div>
    </div>
    <p>Do that a few thousand times and the small network starts guessing right
      before it is told. That number is on screen too.</p>
  </section>

  <section>
    <h2>It can remember the last few seconds</h2>
    <p>Every input used to be <b>instantaneous</b> — what the eyes see now, how
      hungry it is now. Which meant the network physically could not represent
      "I was just here", "that did not work", or "the word came a moment ago and
      I am still acting on it". Every behaviour it could possibly learn was a
      reflex to a single snapshot.</p>
    <p>So the hidden layer now feeds back into itself: the 32 numbers it was
      thinking last frame arrive as 32 more inputs this frame. You can watch that
      loop in the <b>mind</b> panel — the band coloured apart from the rest is the
      only input that does not come from the world.</p>
    <div class="like">The difference is standing in a room versus <b>having just
      walked into it</b>. Same view either way; only one of them lets you know you
      already checked the cupboard.</div>
    <p>Be clear about the size of this. It is <b>short-term state, a second or
      two</b> — enough for "I already tried that", nothing like a memory of
      yesterday. The trace also fades unless the network actively maintains it,
      deliberately: a memory that never decays is one it can never clear, and a
      loop that drives itself hard would pin every unit and report the same thing
      forever regardless of what was happening.</p>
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
      <tr><td>Imitating the planner</td><td>a real target, every frame</td>
        <td>the network guesses what the planner will choose, is told the answer, and the
          error is backpropagated. The only place here it is ever told what the
          right answer was</td></tr>
    </table>
    <p>So the small network is not downstream of the planner — it is <b>a student
      of it</b>. It reads the same world every frame and forms its own opinion; when
      the planner is driving, that opinion is scored against it and corrected. The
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
    <div class="like">Think of how you would work out what a bird's call means.
      You would not be told — you would <b>notice that it always happens near the
      nest</b>, and conclude. That is literally what the
      <b>What it says</b> panel does: it correlates each unit against what was
      happening, and prints the best match plus how strong the correlation is. A
      weak number there means <b>we genuinely do not know yet</b>, and it says so
      rather than guessing.</div>
    <p><b>To you, barely.</b> The network has exactly 7 word channels —
      come, stop, eat, follow, no, good, don't. Speak in any language and a
      language model maps what you said onto one of those seven. It arrives as
      <b>input neurons, never as a command</b>: if saying "come" moved the
      creature, your voice would be a remote control and would prove nothing.
      Obedience has to be learned, and you can watch it fail first.</p>
    <div class="like">Exactly like training a dog. Saying <b>"sit"</b> does not
      operate the dog — it is a noise that means nothing until the dog has
      connected it to something. Say <b>come</b> here and the creature will
      probably ignore you. Say it, then reward what follows, and watch the
      <b>obedience</b> percentage climb from roughly chance. If it never climbs,
      that is a real result about how much a 29,700-parameter network can learn
      from a voice — and it would be reported as one.</div>
    <p><b>To the planner, fully.</b> <span class="hi">The language model</span> understands
      anything you type. "Go stand by the water and wait" needs no training at
      all — which is exactly the gap between the two layers, made visible.</p>
    <p><b>Who answers you.</b> Every sentence reaches both minds at once: the
      network gets its seven-channel version, the planner gets your actual words.
      The reply you hear comes from <b>whichever one is steering</b>. With the
      planner on, it is the planner's own sentence — the same mind that just chose
      what to do — so what it says and what it then does cannot contradict each
      other. Press <kbd>O</kbd> and the network answers instead, and for anything
      outside its seven words the honest answer is that it heard a sound it cannot
      decode.</p>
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
      <tr><td>What it knows</td><td>can "food is nearby" be read back out of its
        32 hidden units by a simple test? If yes, the network has represented it
        somewhere, even though nobody put it there. Measured, not assumed</td></tr>
      <tr><td>What it says</td><td>its 8 signal units, and what each was found to
        correlate with. Discovered, not assigned</td></tr>
      <tr><td>Who is deciding</td><td>the model actually running, the current goal,
        the sentence spoken aloud,
        and the reasoning. The reflex net's own opinion sits beside it</td></tr>
      <tr><td>Live log</td><td>what actually happened, newest first. Press
        <kbd>K</kbd> to copy the whole run</td></tr>
      <tr><td>What this is costing</td><td>real token counts from the provider,
        never an estimate. The garden pauses when you leave it alone</td></tr>
    </table>
  </section>

  <section class="try">
    <h2>Try these four things, in this order</h2>
    <div class="t"><kbd>1</kbd><div><b>Type "go stand by the water and wait"</b>
      It will do it. Nothing was trained for that sentence — the planner simply
      understands language. Now type the same thing and watch the
      <b>7 signal channels</b>: the small network got almost nothing from it.
      That gap between the two layers is the whole design.</div></div>
    <div class="t"><kbd>2</kbd><div><b>Ask "why did you do that?"</b>
      It remembers the last few turns of your conversation, so it will answer
      about the thing it actually just did — and you can argue with it.</div></div>
    <div class="t"><kbd>3</kbd><div><b>Send them on a pointless errand, twice</b>
      Then read <b>Is your voice worth listening to?</b> It is measuring whether
      your instructions leave them better off than their own choices do. Waste
      their time and they are told they may refuse you.</div></div>
    <div class="t"><kbd>4</kbd><div><b>Press <kbd>O</kbd></b>
      The planner switches off. The creatures carry on with nothing but their own
      networks, free, forever. Watching them build a shelter and then watching
      them stop is the most honest thing here.</div></div>
  </section>

  <section>
    <h2>Every key</h2>
    <div class="keys">
      <kbd>type below</kbd><span>say anything to whichever creature is in focus —
        it answers, and it remembers the conversation</span>
      <kbd>E</kbd><span>take the wheel yourself. The brain keeps thinking and the
        panel shows what it <i>wanted</i> to do beside what you did</span>
      <kbd>O</kbd><span>switch the planner off — reflex networks only, free, forever</span>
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
    <span class="hint">reopen any time with <kbd>?</kbd>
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
    this.back.tabIndex = -1;
    this.back.setAttribute("role", "dialog");
    this.back.setAttribute("aria-modal", "true");
    this.back.setAttribute("aria-label", "What Habitat is and how it works");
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

  /**
   * Name the model that is actually configured.
   *
   * The copy says "the planner" throughout and this fills in the fact, rather
   * than the copy naming a vendor it cannot verify. It said GPT for a while after
   * the server had been pointed at Google, which is the precise failure the rest
   * of this project is built to avoid.
   */
  setModel(name, provider) {
    if (!name || name === this._model) return;
    this._model = name;
    for (const el of this.back.querySelectorAll(".modelname")) {
      el.textContent = provider ? `${name} (${provider})` : name;
    }
  }

  isOpen() { return this.back.classList.contains("open"); }

  open() {
    this.back.scrollTop = 0;
    // Force a style flush before the class lands.
    //
    // On the first open the element was appended microseconds ago, so the browser
    // has not yet computed its closed state — it batches the initial styles and
    // the .open class into one recalculation, sees no change to animate, and
    // snaps. Reading a layout property makes it commit the closed state first, so
    // there is something to transition FROM. This is the usual reason a modal
    // "has an animation" that nobody has ever actually seen.
    void this.back.offsetHeight;
    this.back.classList.add("open");
    // The panel scrolls, so the keyboard has to be able to reach it without the
    // reader first hunting for something to click.
    requestAnimationFrame(() => this.back.focus?.());
  }

  close() {
    this.back.classList.remove("open");
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
  }

  toggle() { this.isOpen() ? this.close() : this.open(); }
}
