# Eden

Two creatures in a 3D garden. Each has a neural network for a brain, sees the
world through its own low-resolution eye, and has to find food and water or die.

Built to **show people what a neural network actually is** — not as a metaphor,
but as numbers you can watch change while a thing moves around because of them.

Live: https://eden-garden-aed5ccf78717.herokuapp.com/ — new to the ideas? Read
[docs/CRASH_COURSE.txt](docs/CRASH_COURSE.txt) first.

```bash
GEMINI_API_KEY=... ./run.sh              # or MIND_API_KEY + MIND_BASE_URL for OpenAI
open http://127.0.0.1:8420               # the address run.sh prints
bash tests/smoke.sh                      # every test
```

| key | |
|---|---|
| type below | say anything to the creature in focus |
| `M` | talk out loud instead of typing |
| `E` | **take / release control** (WASD to move) |
| `O` | planner on / off — off is reflex networks only, free |
| `TAB` | switch creature |
| `G` / `N` | praise / scold — moves real weights |
| `H` | hide the panel |

`main.py` is the original 2D pygame prototype (`python main.py`). It still runs,
but everything below describes the web version in `web/` and `server/`.

---

## What's on screen

**The garden.** Fruit, rivers, the Tree at the centre with its golden fruit,
branches and stones for a shelter, rain. **What it sees** shows the creature's
real eye at the resolution its network receives — 24×18, two colour channels.

**The mind.** `915 → 32 → 12`, live: 864 vision values, 4 needs, 7 word
channels, 8 signals from the other creature, and its own 32 hidden values from
the previous frame (short-term memory). Out come forward, turn, eat, push, and
8 signal units the other creature hears. About 29,700 weights. Green positive,
red negative, brightness is magnitude.

**Who is deciding.** A language model — the planner — picks one goal from a
fixed list of 14 whenever something changes, at most every ~9 seconds per
creature, looking at the same eye image. The small network still runs every
frame and its own opinion is shown beside the planner's.

Watch them together and the point lands on its own: the creature turned because
a number changed.

## Talking to them

A sentence reaches both minds. The network gets it squeezed onto 7 word
channels (come, stop, eat, follow, no, good, don't) as **input neurons, never
commands** — obedience has to be learned. The planner gets your actual words.
The reply you hear comes from whichever one is steering, so what a creature says
and what it then does cannot contradict each other.

---

## Why it's built this way

**Two minds, on purpose.** Slow, expensive deliberation (the planner) chooses
goals; a fast, free reflex (the network) runs every frame. The steering between
them is deliberately dumb — face the target, walk — so all the intelligence sits
in choosing the target.

**A tiny retina, not a real picture.** A full image would need a black-box CNN
and could not be drawn on screen. 24×18 can be shown exactly as the network
receives it.

**Small brain.** 32 hidden units is enough for behaviour that looks purposeful
and small enough to fit on screen. A bigger network would be more capable and
teach nobody anything.

**No framework.** The forward pass and backpropagation are hand-written in
`web/brain.js`. Nothing stands between someone and reading it.

**Three ways to learn, each crediting the right thing.** Evolution selects on
survival when the network drives; reinforcement comes from your praise and from
the world judging whether a command was obeyed; and when the planner drives, the
network learns by imitating it — and evolution selects the best *student*
instead, because survival there was the planner's doing.

---

## The honest part

These creatures are **not** alive, do not want anything, and do not understand
the Tree. What looks like intention is matrix multiplication plus selection
pressure. Being able to see that with your own eyes — the numbers *right there*
next to the behaviour they cause — is the whole reason this exists.

The Eden framing is a story people already know, used to carry an idea they
don't. Nothing here is a claim about the story.

---

## On a phone

The controls assumed a keyboard and a mouse with pointer lock, which on a phone
is not a degraded experience but no experience: you could load the garden, watch
two creatures wander, and reach none of `TAB`, `E`, `M`, `G`, `N`, `H` or `O`.
The text box worked, which made it the only way in.

Three separate problems, and only the first is layout:

**The panel becomes a sheet.** The desktop HUD is a wide flex-wrap of columns
with flex bases up to 560px. On a 390px screen that collapsed into one very long
column of cramped 10px text inside a 46vh box — technically responsive, actually
unreadable. Narrow screens get a single column, its own scroll, 62vh of height,
and every font size raised by about 2px. The garden stays visible above it,
because a panel that covers the world explains a world you can no longer see.

**The mind diagram is sized in JS.** It was a hard 560×176, so the single panel
most worth looking at hung off the side of the screen. Writing that properly
turned up a bug that had been there since the panel was built: assigning
`canvas.width` *resets* the context including its transform, so the old
devicePixelRatio `scale()` was being wiped two lines later and every curve had
been drawn at 1× and stretched on every retina display since. The comment above
it claimed the opposite.

**The garden stops being a backdrop.** It used to be sized to the window, with
the panel laid over it as a fixed overlay — invisible on a desktop, where the
panel covers 46vh of sky and nobody minds. On a phone the panel needs most of the
screen to be readable at all, so it was covering most of the *world*: the
explanation sitting on top of the thing being explained. The renderer now sizes
to a `#stage` element instead, so the split is a CSS question — one custom
property, `--stage-h` — and a `ResizeObserver` keeps the camera and the canvas
following it. Desktop is the same code path with `#stage { inset:0 }`; there is
no device branch in the JavaScript.

That breakpoint is `max-width: 820px` **or** a short landscape viewport, because
a phone in landscape is commonly *wider* than 820px — an iPhone 14 is 844 — and a
width-only rule dropped exactly those devices back to a floating panel over a
letterboxed garden.

**Tilt answers two problems at once,** which is why it is worth a permission
prompt. Looking around needed a replacement for pointer lock, and steering needed
an analogue axis; a phone in the hand already has a continuous two-axis input
that nothing on screen has to make room for. Unlike a virtual joystick it does
not cover the thing you are trying to watch.

Tilt is off until you tap `tilt` — iOS gates the sensor behind a grant that only
counts inside a user gesture, and always-on tilt makes reading the panel
impossible. Switching it on **calibrates to however you are holding the phone**,
because nobody holds one flat and measuring the deadzone from zero would mean
permanent hard-left for anyone reading at a comfortable angle. Rotating the
device swaps which axis means "sideways" and re-calibrates.

`tests/touch_test.mjs` pins that maths. It is trigonometry against a sensor no
laptop has, and every way of getting it wrong yields a phone that steers badly
rather than a page that looks broken — invisible on this machine, obvious in
somebody's hand.

---

## Birth

"Generation" used to mean a stopwatch. `nextGeneration()` fired every 150 seconds
regardless of what had happened, wiped both brains, and cloned them from whichever
scored higher. Nobody was born, and nobody's death mattered — dying just ended the
round early. **A lineage that continues because a creature survived long enough to
reproduce is evolution; a timer that clones the leader is a stopwatch with mutation
attached.**

Two fed adults standing near each other, past a cooldown and under the population
cap, have a child. It is a real new body with a real new brain, it starts at 55% size
and grows over 45 seconds, and until it is grown it cannot help move a stone — a
child leaning on one is not a second pair of hands, and without that check a family
could fake the only cooperative act in the world by standing still.

Breeding **costs both parents** hunger and energy, so a population that grows
recklessly starves. Whether they can afford a child is a question the world answers
rather than a number I chose.

A generation is now a *measurement*, not a reset: the population persists across the
boundary, and selection happens where it belongs — creatures that stay fed live long
enough to breed. The old reset survives only for collapse, because one creature
cannot continue a line and none can do anything.

### A child has to be raised, not just born

Growth was a timer, and that made children furniture: they grew whether anybody
looked after them or not, so being born was the whole story and being raised was
nothing.

**A child cannot feed itself at all.** It grows only on meals an adult hands it —
three of them — and it starves like anything else. Growth is whichever of time and
food is further behind, so a child nobody feeds stays a child and then dies.

The cost is the feature. Feeding comes out of the adult's **own** reserves; there is
no separate supply. So care competes with self-interest every single time, and a
creature that always feeds the baby goes hungry. An adult above 0.82 hunger cannot
give at all, because handing over your last reserves kills both of you and that is
not care, it is arithmetic nobody wins.

**Nothing tells them to be good parents.** The prompt states the mechanics and the
cost and stops there. A lineage that neglects its children simply has no descendants,
and whether that pressure is enough for care to appear is the question rather than
the assumption. `born` against `raised` is the whole reading, and a run can produce
children and raise none.

A child also cannot help move a stone. Without that check a newborn standing near one
counts as a second pair of hands, and the only genuinely cooperative act in the world
becomes something a family can fake by standing still.

### Crossover happens at the level of hidden units

Uniform per-weight crossover is the obvious choice and it is close to noise for a
network. Two brains that both work have no reason to use hidden unit 7 for the same
thing — mutation permutes them arbitrarily — so mixing weight 4 of unit 7 from one
parent with weight 5 of the same unit from the other combines halves of two unrelated
features. That is the **competing conventions** problem, and nothing about the
resulting child looks broken; it simply never inherits anything.

A whole unit is a functional piece: its incoming weights decide what it detects, its
outgoing weights decide what that causes. Units are taken intact, so a child inherits
recognisable behaviours from each parent. `tests/lineage_test.mjs` asserts exactly
that — every weight in a child is traceable to one parent, and each unit's incoming,
bias and outgoing all come from the *same* one.

### The new experiment: Lamarck or Darwin

The network learns twice over — within a life by imitating the planner, across lives
by selection. So when two creatures have a child, does it inherit what its parents
**learned**, or what they were **born** with?

```
/                  learned — Lamarckian. A life's experience passes on.
/?inherit=born     born    — Darwinian. Only starting weights breed.
```

One flag, recorded on the run, and the dashboard compares them. Which wins here is
not obvious and is not something I should settle by writing a comment about it.

---

## Memory

Every input was instantaneous: 864 vision values, four needs, seven word channels,
eight signals from the other creature — all describing *this frame* and nothing
else. So the network could not represent "I was just here", "that did not work", or
"the word came a second ago and I am still acting on it". Every behaviour it was
capable of was a reflex to a snapshot, and no amount of training fixes something
the architecture cannot express.

The hidden layer now feeds back into itself. The 32 activations from the previous
frame arrive as 32 more inputs, so this frame's thought is computed partly from the
last one — an Elman network, four lines, and the forward pass is still one matrix
multiply. `915 → 32 → 12`, about 29,700 parameters.

It is **short-term state, not episodic memory**: a second or two, which is what "I
already tried that" needs. The prompts still say they have no memory of yesterday,
because they don't.

Fed back at **0.9 rather than 1.0**, and that leak is the whole safety story. `tanh`
stops the values exploding numerically, but nothing stops a unit that drives itself
hard from saturating — and a pinned network reports the same thing forever
regardless of the world, which looks exactly like a broken simulation and is
strictly worse than having no memory at all. At 0.9 the default is forgetting;
holding something longer requires the network to actively maintain it, which
selection and distillation can shape. `tests/memory_test.mjs` spends most of itself
on that failure: 600 frames of changing input, 600 frames of *unchanging* input,
and a brain with 6× weights, all requiring no unit pinned at ±1.

**A saved brain is grown, not discarded.** Widening the input layer used to delete
any saved champion — which on this change would have thrown away the network that
actually built the shelter. `w1` is indexed `[input * nHidden + hidden]` and the
hidden count did not change, so every old weight keeps its exact address and the new
ones are appended at **zero**: the grown network computes bit-for-bit what the old
one did, and learning discovers what to do with memory from there. Shrinking is
still a discard, because dropping inputs means choosing which learned weights to
destroy and there is no honest way to choose.

---

## The explainer

27 panels of live numbers, and nothing on screen says which of them is a neural
network, which is a language model, and which was *measured* rather than
asserted — the one distinction this project exists to make. Without that, it
reads as a screensaver with unusually good telemetry.

So `web/about.js` is a modal that opens on a first visit and is reachable after
that from `?`, the `about` button on a phone, or the link in the key list. It
covers the two-tier architecture and which tier costs money, the three learning
mechanisms and which one carries a real target, why a spoken word arrives as
input neurons instead of as a command, what the one rule is, and how to read each
panel.

---

## The database

Every run's numbers go to a real table, because the question actually worth asking
is a comparison **between** runs. "Did memory help?" cannot be answered by a store
that only knows about the current one, and `localStorage` only ever knows about the
current one.

```
runs            one row per run, carrying the CONFIGURATION that produced it —
                net shape, planner model, provider. Without that, two series of
                generations are incomparable and the table is just numbers.
generations     the time series: agreement, best_agreement, fitness, stones,
                branches, shelter_done, lessons, planner_on
milestones      one row per kind per run: the generation and the agreement figure
                at the moment it FIRST happened
voice_records   the experiment — voice_rate against own_rate per creature
```

`planner_on` is on every generation rather than on the run, because `O` toggles it
mid-run and a fitness from a planned generation is not the same quantity as one from
a reflex generation. Anything that averages across them without filtering is wrong,
and that column is what makes it filterable.

### The dashboard

**`/dashboard`** — every run, and what changed between them.

Three charts, and the reason there are three rather than one is the single worst
chart mistake there is: imitation is 0–1, fitness is in the thousands, and shelter is
a count out of three. A dual axis would invent a correlation that is not in the data,
so they are separate plots. Stones and branches *do* share one, because both are
indexed to their own requirement and drawn as "percent of what is needed" — one
honest scale rather than two arbitrary ones.

Up to **three runs at a time**, because the validated palette clears the all-pairs
colourblind floors for its first three slots and not beyond, and an overlaid line can
be adjacent to any other. It is also the point past which overlaid lines are mud.

A run **keeps its colour** while selected. The obvious implementation — colour by
row index after filtering — repaints the survivors when you remove one series, so a
reader who learned "the 915 run is blue" gets lied to by a filter. `tests/dash_test.mjs`
pins that, along with the direction of the voice subtraction: both numbers are drift
where *lower* is better, so `own − voice` must be positive when listening helped, and
the other order would invert the only reading that chart has.

Read it over HTTP:

```
GET /runs                  every run, with generations, best agreement, and the
                           generation each shelter was first finished
GET /run?id=<run>          one run's full series plus its milestones
GET /export.csv?id=<run>   the same, for a spreadsheet
GET /db                    what backend, where, how much is in it
```

### SQLite locally, Postgres deployed — and that is not a preference

```bash
./run.sh                   # writes eden.db beside the repo. Free, zero setup.
```

**A platform dyno has an ephemeral filesystem.** A SQLite file there collects data
all afternoon and is destroyed on the next restart — which happens on deploy and at
least once a day on its own, silently, with nothing in the logs. For a store whose
entire purpose is history that is the worst failure mode there is, so the server
prints a loud warning when it detects that combination.

Durable history needs Postgres:

```bash
heroku addons:create heroku-postgresql:essential-0   # ~$5/month
```

That sets `DATABASE_URL`, which is the only switch — the code picks Postgres when it
is present and SQLite when it is not, and the schema is written against the small
intersection of both dialects (no `RETURNING`, no `ON CONFLICT`, no arrays) so one
set of statements works in either.

### Why writes are idempotent

The client resends its unsent tail on every sync, because the alternative is losing
rows to a dropped response. So a duplicate is the *normal* failure rather than an
edge case, and every write is keyed — `(run, generation)`, `(run, kind)`,
`(run, generation, creature)` — with a delete-then-insert rather than an upsert,
since `ON CONFLICT` and `MERGE` differ between the two dialects.

Duplicates would corrupt every average computed afterwards, silently, which is why
`tests/store_test.py` spends most of its 38 assertions on that and on run isolation
rather than on whether a row can be written at all.

---

## Running it on a server

One process, one port. `server/mind.py` serves `web/` *and* the API, which is
the only shape that works on a platform: a dyno is given exactly one port and it
is assigned at boot, so a second server on a hardcoded port cannot be reached.
The client asks the origin it was served from.

```bash
heroku create your-app
heroku config:set -a your-app \
  MIND_BASE_URL=https://api.openai.com/v1 \
  MIND_API_KEY=sk-... \
  MIND_DAILY_CAP=1500
git push heroku main
```

`requirements.txt` is empty on purpose — the web build is pure standard library,
so there is nothing to install and nothing to break a deploy. The file still has
to exist, because it is what identifies this as a Python app.

### What it costs to run

Measured from the throttle table, with both creatures planned (the default) and
every gate saturated:

| call | per hour | input tokens/hour |
|---|---|---|
| `plan` | 800 | 2,070,000 |
| `talk` | 554 | 370,000 |
| `dialogue` | 257 | 179,000 |
| **total** | **1,611** | **~2.6M** |

Three things follow from that, and all three shaped the code:

**`plan` is 79% of the bill, and `PLAN_SYSTEM` alone is 61% of every input
token** — a static 2,000-token block re-sent on every call. Whether the provider
serves it from its prompt cache is therefore the single largest factor in what
this costs, which is why `/usage` reports `cached` separately. If that number
stays at zero, the static prompt is being paid for in full every time.

**The dominant knob is the `plan` throttle** in `web/mindclient.js` — one number.
Raising it from 9s to 20s cuts total spend by more than half; the creatures
re-decide less often, which is mostly invisible because `situationSignature`
already refuses to re-plan an unchanged world.

**An unattended tab used to spend indefinitely.** A backgrounded tab was safe by
accident, since browsers stop `requestAnimationFrame`, but one left visible on a
second monitor was not. The four self-driving call kinds now stop when the tab is
hidden or after five minutes without input. Anything you initiate — typing,
speaking — is never gated, because refusing those would break the feature to save
a fraction of the cost.

`GET /usage` returns the provider's own accounting, and the HUD shows it live.
Every cost number here is an estimate; that endpoint is not.

Measured on the deployed app, with `gpt-6-astra` planning:

| | |
|---|---|
| one plan call | ~2,050 input / ~50 output tokens |
| **cached share of input** | **68–91%** |
| 20 simultaneous page loads | all 200, median 0.99s |
| 6 simultaneous plan calls | all served, median 3.0s |

The cached figure is the one that matters and it is why this is affordable:
`PLAN_SYSTEM` is a static ~2,000-token prefix on every planning call, and the
provider is serving nearly all of it from cache.

**Counters are in-process and reset when the dyno restarts** — on deploy, and once
a day on Heroku's own cycle. They answer "what is this costing me right now",
which is the question worth answering cheaply; a month-to-date total belongs on
the provider's billing page, which is authoritative in a way a process in memory
can never be.

### More than one visitor

Each visitor runs their own garden in their own browser, so **rendering does not
share anything** — twenty people is twenty independent simulations and the server
only hands out static files.

What *is* shared is the API key, and cost scales linearly with however many people
have the page open. Two limits keep that from being one person's problem:
`MIND_VISITOR_CAP` is a per-visitor daily call allowance, so a heavy user hits
their own ceiling before anyone else's, and the narrate throttle is per visitor
too — it used to be a single global timestamp, which meant one person's call put
every *other* person into a 2.5-second refusal.

Visitors are keyed on the first entry of `X-Forwarded-For`. That is not identity
and cannot be: there are no accounts, a phone on cellular changes address, an
office shares one. It is enough for the actual goal.

The real ceiling above all of this is the provider's own rate limit on the
account, not this server.

**`MIND_DAILY_CAP` is the limit that matters.** Every other throttle here is
per-browser: the client's timers, its cache, its request coalescing. None of that
survives a stranger with devtools open, and the bill is yours. There are two caps —
`MIND_DAILY_CAP` on calls and `MIND_DAILY_TOKENS` on tokens — enforced in the
server and surfaced to the page as the same "quota spent" state the UI already
explains. Tokens are the honest unit: a `plan` call carries ~2,600 input tokens
and an `interpret` call ~200, so counting them alike prices the expensive one at
the cheap one's rate.

The first version of this shipped `MIND_DAILY_CAP=1500`, which at a measured
1,600 calls an hour is **56 minutes** of runtime wearing the word "daily". It
would have stopped them mid-sentence and looked like a bug. It is blunt on purpose —
being fair between visitors would need accounts, and what is being protected is
a spending limit rather than something anyone has a claim on.

Local development is the same command, so there is no configuration that exists
only in production:

```bash
MIND_API_KEY=sk-... MIND_BASE_URL=https://api.openai.com/v1 ./run.sh
```

---

## Status — v1

Working: world, ray vision, brains, needs, death, neuroevolution with elitism,
live brain inspector.

The Tree currently feeds a creature completely and marks it permanently. **No
consequence is attached yet** — that is deliberately the next experiment, and
inventing one now would prejudge what it's for.

### A bug worth keeping in the notes

The first evolution run hit fitness 3480 at generation 2 and was back to 465 by
generation 5. Both children were mutated copies of the champion, so a good brain
could simply be lost — evolution was throwing away its best result every round.

Fixed with **elitism**: one child is an exact copy, only the other mutates. It's
a classic mistake and a good thing to show people, because the failure looks
exactly like "the AI isn't learning" when the algorithm was fine and the
bookkeeping was wrong.
