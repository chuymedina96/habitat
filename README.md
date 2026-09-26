# Eden

Two creatures in a garden. Each has a neural network for a brain, sees the world
through a fan of vision rays, and has to find food and water or die.

Built to **show people what a neural network actually is** — not as a metaphor,
but as numbers you can watch change while a thing moves around because of them.

```bash
python3 -m venv .venv
.venv/bin/pip install numpy pygame-ce

.venv/bin/python main.py                 # watch
.venv/bin/python main.py --train 40      # evolve 40 generations first
```

| key | |
|---|---|
| `TAB` | switch creature |
| `E` | **take / release control** |
| `WASD` or arrows | move · `SPACE` eat |
| `N` / `R` | next generation / reset |
| `V` | toggle vision rays |
| `F` / `P` | fast-forward / pause |

---

## What's on screen

**Top — the garden.** Red fruit, blue pools, the Tree at the centre. The
translucent fan out of the selected creature is its vision, coloured by whatever
each ray hit — you see exactly what it sees, as it sees it.

**Bottom — the mind.** 69 inputs, 24 hidden units, 3 outputs, live. Green
positive, red negative, brightness is magnitude.

Watch them together and the point lands on its own: the creature turned because
a number changed.

## Playing it

Press `E` and you're driving. WASD to move, SPACE to eat.

**The brain does not stop when you take over.** It keeps reading the garden and
choosing actions, and the panel shows what it *wanted* to do beside what you
actually did. Steering a creature while watching its brain disagree with you is
the most direct way to feel what the network is for — and when a trained one
starts agreeing with you, that's the lesson landing.

Player input goes through the same three numbers a brain outputs — forward,
turn, eat — rather than a separate movement path. Human and network stay exactly
comparable, which is the only reason that side-by-side means anything.

---

## Why it's built this way

**The static scene is baked once.** Grass, pools, the Tree and every shadow
never change, so they are drawn into one Surface at startup and blitted whole —
one operation per frame instead of thousands. Only creatures, fruit and rays are
drawn live. Measured: **10ms to bake, 2ms per frame**, about 500fps of headroom.
That is what lets the garden look like a place rather than like circles.

**Rays, not pixels.** The realistic choice is to render a retina and feed it to a
CNN. That would be a black box, which defeats the entire purpose — and it is the
thing that would turn a smooth simulation into a slideshow. Rays can be *drawn*,
so a viewer sees the input and the behaviour at once.

**Small brain.** 24 hidden units is enough for behaviour that looks purposeful
and small enough to fit on screen. A bigger network would be more capable and
teach nobody anything.

**Numpy, no framework.** Every line of the forward pass is readable, and nothing
stands between someone and running it.

**Evolution, not gradient descent.** There is no labelled "correct move" to
imitate. Neuroevolution is also watchable: the population is two, and selection
is one line of code.

---

## The honest part

These creatures are **not** alive, do not want anything, and do not understand
the Tree. What looks like intention is matrix multiplication plus selection
pressure. Being able to see that with your own eyes — the numbers *right there*
next to the behaviour they cause — is the whole reason this exists.

The Eden framing is a story people already know, used to carry an idea they
don't. Nothing here is a claim about the story.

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

**`MIND_DAILY_CAP` is the limit that matters.** Every other throttle here is
per-browser: the client's timers, its cache, its request coalescing. None of that
survives a stranger with devtools open, and the bill is yours. The cap is a hard
count of upstream calls per day, enforced in the server, surfaced to the page as
the same "quota spent" state the UI already explains. It is blunt on purpose —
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
