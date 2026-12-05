# Habitat — two minds that need each other

**One line:** give them a problem neither can solve alone, and let communication
become the solution rather than the decoration.

**Status:** v0 spec, written 2026-09-14. Builds on `SPEC_SHEET_3D.md` and
`SPEC_SHEET_MIND.md`.

---

## 0. Why they only narrate — read this first

The complaint is exact: *"it's mostly like two LLMs just describing their
environment."* That is precisely what is happening, and it is not a prompt
problem.

**The LLM has no causal role.** It reads state and writes sentences. Nothing it
says reaches the simulation. Ask it to be more interesting and you get more
interesting *descriptions of the same behaviour* — which is the definition of
decoration.

Meanwhile the creatures genuinely cannot do anything together, because nothing
in the world requires it. Their whole existence is: find fruit, find water, do
not starve. Both of those are solitary. A creature that ignores the other one
entirely does exactly as well as one that cooperates, so there is no pressure
toward coordination and nothing for a signal to be *about*.

So the order of operations is:

> **Build a problem that needs two. Then communication has something to carry,
> and the narration has something worth narrating.**

Not the other way round. Any amount of LLM work before that produces better
prose about two creatures wandering separately.

### What is already in place

Three pieces landed recently and this feature is the thing that joins them up:

- **A real channel.** 8 concept units per creature, arriving in the other's
  senses attenuated by distance. Net-to-net, no language.
- **Credit for informative signalling.** A creature earns when it signals while
  seeing food and the other then eats. Real, but narrow.
- **Weather.** Rain arrives on a cycle and is visible in the vision buffer.
  **It currently costs nothing.** That is the opening.

---

## 1. The forcing function: rain that hurts, shelter that takes two

### 1.1 Make the storm a real cost

Rain drains warmth. Warmth is a fourth need alongside hunger and thirst, and it
only falls while a creature is out in the open during a storm. At zero, it dies.

This costs almost nothing to build and changes everything downstream: for the
first time the garden has a problem that is not solved by walking to an object
and touching it.

- `warmth` falls at a steady rate while `wet > 0.4` and the creature is not
  sheltered; recovers slowly when dry or sheltered
- It is a **sense**, like hunger and thirst, so the network can feel it coming
- The storm cycle is already 30s clear / 25s rain, which is enough time to be
  caught out and enough to prepare

**Why warmth and not damage:** a need the network can feel and act on teaches
something. Instant damage just kills creatures that were unlucky.

### 1.2 Shelter that one creature cannot build

A shelter site at a fixed location. Three stones lie nearby. A stone moves only
while **both creatures push it at the same time** — one pushing alone
accomplishes nothing at all.

That single rule is the whole feature. It cannot be brute-forced by a solitary
optimiser, it has a visible intermediate state, and the reward is unambiguous.

- **Push** is a new action output, so the network can choose it
- A stone advances only while both are within range **and** both are pushing,
  in the same tick
- Progress is visible: the stone visibly moves, and partial progress persists
- Three stones complete the shelter; inside it, `warmth` stops falling

**Why simultaneity rather than turn-taking:** simultaneous action is the
simplest possible thing that cannot be faked by two independent agents. Either
they coordinate or the stone does not move, and there is no partial credit for
almost coordinating.

### 1.3 What pays

| behaviour | credit | why |
|---|---|---|
| surviving a storm | existing age reward | shelter helps you live |
| pushing while the other pushes | **+30 each** | the coordinated act itself |
| completing a stone | +60 each | progress, shared |
| sheltering during rain | warmth preserved | the point of the thing |

Both are paid for a joint push, always. Splitting the credit or paying only the
initiator would select for freeloading, and the interesting question is whether
coordination emerges at all — not whether it can be gamed.

---

## 2. Communication that carries information

Right now the concept units *correlate* with state. Coordination needs more than
correlation: it needs a signal that changes what the other one does, right now.

The honest way to get there is not to assign meanings. It is to build a task
where synchrony pays and let selection do the rest.

### 2.1 Why this should work

A creature standing at a stone cannot move it alone. Its most valuable act is to
make the other one come and push. The only channel it has is the concept units.
So any unit that reliably fires at the stone, and reliably makes the other
approach, earns both of them 30 fitness a tick.

That is a gradient toward meaning, and it is the first one this project has had.

### 2.2 What to measure

The lexicon already correlates units against world facts. Add two facts that
only exist once §1.2 does:

- `at_a_stone`
- `pushing`

If a unit's correlation with `at_a_stone` climbs across generations, **a word for
"stone" has evolved.** That is a publishable-shaped result and the single most
interesting number this project can produce.

### 2.3 The honest failure mode, stated up front

This may not work. Neuroevolution on a 20,000-parameter network with two agents
is a thin substrate for emergent signalling, and the literature gets results
like this with far larger populations and many thousands of generations.

Two creatures and a browser tab may simply not be enough — and that is a real
result worth reporting rather than a bug to hide. **Build the measurement so the
negative answer is legible**, not just the positive one.

Mitigations if it stalls:
- More creatures (population of 8, still two on screen)
- Headless fast-forward, already sketched in `SPEC_SHEET_3D.md` §4.7.2
- Reward *approaching* a stone the other is at, as a shaping step toward the
  full coordinated push

---

## 3. The voice, actually landing

*"I was basically able to tell that it was a voice, but I need it to actually
hear and understand my voice."*

### 3.1 What already works, and what does not

Interpretation is solid — "walk over there" → `come`, in any language. What is
missing is that **obeying rarely changes anything for the creature**, so there is
little pressure to learn it. Eligibility traces and shaped reward fixed the
credit assignment; the remaining gap is that the commands are not about anything
that matters.

### 3.2 Commands that matter

With §1 built, two new signals become worth learning, because they are about the
only task that pays:

- `push` — do the thing, now
- `here` — come to where I am pointing

**Cost to be honest about:** adding words changes `WORDS.length`, which changes
`N_SENSES`, which invalidates every saved brain. This needs a deliberate reset
and a version bump on `eden.best` in localStorage, not a silent break.

### 3.3 The operator's voice, measured

This is the thing worth watching: does a creature that obeys the voice outlive
one that ignores it?

Run both — a generation where obedience is rewarded and one where it is not —
and plot survival. Either the voice earns its keep or it does not, and either
answer is interesting.

---

## 4. Conversation with memory, on a budget

*"Make the LLM more context-based conversational... not sure if we can do that
without using too many tokens."*

Measured, at `gpt-4.1-mini`: **~$0.0003 per exchange.** $10 is about 33,000
exchanges. Context is affordable; the constraint is taste, not money.

### 4.1 A rolling memory, bounded

Keep the last **3 exchanges** per creature in a ring buffer, passed as prior
turns. Cost rises to roughly $0.0005 per call — still under two cents an hour of
continuous conversation.

What that buys: it can say *"the voice came again"* rather than meeting you new
every time, and the dialogue between them can build across turns instead of
resetting.

### 4.2 What memory must NOT do

The creature has no episodic memory. It cannot remember yesterday, hold a grudge,
or refer to something it saw an hour ago — its brain is 32 hidden units with no
recurrence.

So the memory belongs to the **translator**, not the creature, and the prompt has
to say so. This is the same line `SPEC_SHEET_MIND` §0 draws: the LLM may narrate
what a reader has seen, never invent an inner life the network does not have.

A safe framing: the translator remembers the conversation; the creature only ever
has now.

### 4.3 Cheaper, not just richer

- **Only speak when something changed** — already built, and it is the single
  biggest saving
- **Cache aggressively** — already built for interpretation
- **One call for both creatures** — already built for dialogue
- **Skip narration entirely when nobody is watching** (tab hidden). Not built.
  `document.visibilityState` is two lines and stops paying for a background tab.

---

## 5. Build order

| # | milestone | done when |
|---|---|---|
| **T1** | `warmth` need, drains in rain, shown in the HUD | the storm is dangerous |
| **T2** | Shelter site, stones, `push` output, two-creature rule | one of them cannot move a stone, and you can see that |
| **T3** | Joint-push credit + completion credit | the fitness readout moves when they cooperate |
| **T4** | `at_a_stone` / `pushing` in the lexicon | you can watch a word for "stone" evolve, or fail to |
| **T5** | `push` / `here` commands, brain version bump | your voice is about the task that pays |
| **T6** | 3-turn rolling context, visibility-gated narration | it answers in a conversation, not in isolation |

**T1–T3 is the feature.** T4 is the measurement that makes it science rather than
a demo. T5–T6 are polish and should not be started first, however tempting.

---

## 6. Decisions worth defending

**The simulation changes before the LLM does.** Everything in §4 makes the
narration better at describing behaviour. Nothing in §4 creates behaviour. Doing
it first would produce eloquent descriptions of two creatures still wandering
separately, which is exactly the current complaint with better adjectives.

**Both get paid for a joint push.** Splitting the reward selects for freeloading
and the question here is whether coordination appears at all.

**No rule is given about the shelter.** Per the standing preference: they learn
their environment rather than being told about it. Nothing announces that stones
are movable or that shelter helps — it is in the world, it is perceivable, and it
pays. If they never find it, that is the answer.

**The negative result ships too.** Emergent signalling with two agents and 20,000
parameters may not happen. The measurement is built so that "it did not evolve"
is a legible outcome rather than an ambiguous silence, because a demo that can
only succeed is not measuring anything.

---

## 7. Open questions

1. **Population size.** Two creatures is the story; eight would evolve far
   faster. Keep two on screen and breed from a larger hidden pool?
2. **Does the Tree interact with shelter?** A off-limits fruit that clears hunger
   instantly becomes very tempting when you are also freezing.
3. **Should the human be able to push?** Helping them move a stone is a lovely
   moment, but it lets the player solve the coordination problem for them and
   removes the pressure the whole feature depends on.
4. **Is warmth a fourth need, or does rain accelerate hunger?** Reusing hunger is
   cheaper and needs no new sense; a distinct need is clearer to watch and gives
   the network something new to represent.
