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

`SPACE` pause · `TAB` switch creature · `N` next generation · `R` reset ·
`F` fast-forward · `ESC` quit

---

## What's on screen

**Left — the garden.** Red circles are food, blue is water, gold in the centre is
the Tree. The coloured lines fanning out of the selected creature are its vision
rays, drawn in the colour of whatever each ray hit. You are seeing exactly what
it sees, at the moment it sees it.

**Right — the brain.** Its 69 inputs, 24 hidden units and 3 outputs, live. Green
is positive, red is negative, brightness is magnitude.

Watch the two panels together and the point lands on its own: the creature turns
because a number changed.

---

## Why it's built this way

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
