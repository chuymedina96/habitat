# Eden — thoughts, a commandment, and a voice

**One line:** make the creatures' inner state readable as language, give them a
rule they can break, and let you speak to them.

**Status:** v0 spec, written 2026-09-08. Builds on `SPEC_SHEET_3D.md`.

---

## 0. The honesty problem — read this first

There is an easy version of "thoughts" that would take an afternoon:

```python
if sees_fruit and hunger > 0.6:
    thought = "I'm hungry. There's fruit."
```

**That is a lie with a text box around it.** The creature isn't thinking it; a
template matched a condition and printed a sentence. For a project whose entire
purpose is showing people what neural networks actually do, shipping that would
be worse than shipping nothing — it teaches the opposite of the truth.

There is a second easy version: pipe the world state into an LLM and let it
narrate in first person. That produces *beautiful* output and is **even more
misleading**, because now a genuinely intelligent system is speaking on behalf of
a 20,000-parameter network that has no language and no self.

So this document draws a hard line:

> **A thought must be a decoded reading of the network's real internal state.**
> If it doesn't change when the activations change, it isn't a thought.

Everything below is built to that rule. Where an LLM appears, it is labelled on
screen as a **translator**, never as the creature.

---

## 1. What a thought honestly can be

The brain is `768 → 32 → 3`. There is no language in there and there never will
be. But there *is* structure, and structure can be read out.

### 1.1 Tier one — probes (build first)

A **probe** is a tiny classifier trained to predict something about the world
from the hidden layer alone. If a linear probe can read "fruit is in view" out of
those 32 numbers at 90% accuracy, then that information **demonstrably exists**
in the creature's head. That is not a metaphor; it is a measurement.

Probes to train:
- `fruit_visible`, `fruit_bearing` (left / centre / right)
- `water_visible`, `water_near`
- `tree_visible`
- `wall_ahead`
- `is_hungry`, `is_thirsty` (from hidden state, *not* read off the need directly
  — the question is whether the creature represents its own hunger internally)

The thought line is then assembled from what the probes actually report:

> *fruit, slightly left · hungry · no water in sight*

Unglamorous, and **every word of it is earned**. When a probe reads 55%, the
label says so — an honest "unsure" beats a confident fabrication.

### 1.2 Tier two — a language head (build second)

Add a fourth output group to the network: **N discrete "concept" units**,
trained alongside behaviour, each mapped to a fixed word.

The creature learns which units to fire because firing them correctly is
rewarded. What emerges is a private vocabulary that we then read. The words are
ours; the *choice of when to say them* is the network's.

This is close to how real interpretability research works, and it is the most
intellectually honest "thought" available here.

### 1.3 Tier three — the translator (optional, clearly labelled)

Feed the probe readings and action history to an LLM and let it write fluent
first-person narration.

**On screen this must be visually separated and labelled** — a different panel,
different colour, the word *translation*. Something like:

> **probe readout:** `fruit 0.91 · bearing -0.3 · hungry 0.88 · water 0.04`
> **translation:** *"There's food just to my left and I'm getting hungry."*

The reader must always be able to see what was measured and what was written
about it. Collapse those two and the project becomes a magic trick.

---

## 2. The commandment

The Tree has had no consequence attached since v1, deliberately. This is it.

### 2.1 The rule
> *Eat from any tree in the garden, but not from the Tree at the centre.*

### 2.2 How a creature could possibly know it
Three mechanisms, and they teach different things:

| mechanism | what it demonstrates |
|---|---|
| **Evolved** — eating from the Tree costs fitness | instinct: avoidance with no understanding of why |
| **Learned in life** — eating causes an immediate negative signal | conditioning within a single lifetime |
| **Told** — the rule arrives on the audio channel (§3) | obedience to instruction, which is the interesting one |

### 2.3 What makes it worth watching
The Tree must stay **genuinely tempting** — it removes all hunger instantly,
which no ordinary fruit does. A rule you have no incentive to break is not a
rule, it is a fact about the map.

So the honest experiment is: *when hunger is high enough, does the penalty still
hold?* Every creature has a breaking point and it is measurable. That number —
"Adam broke at hunger 0.83" — is the most interesting output this project can
produce.

### 2.4 What this is not
It is **not** a claim about the biblical story, and nothing in the UI should
imply the simulation says anything about free will, sin, or morality. It is a
tempting reward with a delayed penalty, which is a well-studied thing in
reinforcement learning, wearing a name people already know.

---

## 3. Speaking to them

### 3.1 Input
Browser `SpeechRecognition` → text → a small fixed vocabulary. No LLM in this
path; the point is a clean signal, not comprehension.

Commands: `come`, `stop`, `eat`, `follow`, `no`, `good`, plus `don't eat that`
for the commandment.

### 3.2 How the creature receives it
**As extra input neurons, not as a function call.** The word arrives as a
one-hot vector appended to the senses. Nothing forces the creature to act on it.

That distinction is the whole feature. If `come` teleported it toward you, the
audio would be a remote control and would demonstrate nothing. As an input
neuron, obedience has to be *learned* — and you can watch it fail to obey early
on and gradually start complying, which is the actual lesson.

### 3.3 Reward shaping
`good` and `no` act as immediate reinforcement, so you can train a creature by
voice in real time. This is the demo people will remember: talking a creature
into a behaviour and watching the probe readout change while you do it.

### 3.4 Honest limits, stated in the UI
The creature does **not** understand English. It has learned that a particular
input pattern precedes reward. That is closer to dog training than conversation,
and saying so plainly makes the demo more impressive rather than less.

---

## 4. Build order

| # | milestone | done when |
|---|---|---|
| **M1** | Probe harness: log hidden states + world labels, train linear probes offline | you can measure what's in the head |
| **M2** | Live probe readout in the panel, with confidence shown | honest thoughts on screen |
| **M3** | Commandment: Tree penalty, breaking-point telemetry | you can watch a rule get broken |
| **M4** | Audio in, words as input neurons, `good`/`no` reinforcement | you can train one by voice |
| **M5** | Language head — learned concept units mapped to words | thoughts the network chose to have |
| **M6** | Optional LLM translator, clearly labelled | fluent narration, honestly framed |

M1–M2 is the honest core and should ship before anything else. M6 is the one to
skip if it starts feeling like a costume.

---

## 5. Decisions worth defending

**Probes before language.** A probe is a measurement with an accuracy number
attached. Generated text has no such anchor. Building the measurable thing first
means everything after it can be checked against something real.

**Words as input neurons, not commands.** Obedience that has to be learned is
worth watching. Obedience that is hardcoded is a puppet with extra steps.

**Confidence is always displayed.** A thought shown at 52% and one shown at 97%
are different claims about the creature's mind, and hiding that difference is
where honest interpretability quietly becomes theatre.

**The LLM never speaks as the creature.** It is a translation layer with its own
panel and its own label, or it isn't in the build.

---

## 6. Open questions

1. **How many concept units** in the language head? Too few and it collapses to
   "food/notfood"; too many and nothing is learned per unit. Start at 8.
2. **Does the commandment penalty go in fitness, or in lifetime reward, or
   both?** These produce different creatures and it is worth running all three.
3. **Whose voice?** Anyone speaking, or a designated "voice of the garden"? The
   second is more thematic and simpler to build.
4. **Do Adam and Eve hear each other?** If a creature can emit a concept unit as
   sound, and another can hear it, that is communication evolving from scratch —
   easily the most ambitious idea in this document and the best demo in it.
