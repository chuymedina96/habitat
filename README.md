# Habitat

A machine learning experiment you can watch. Two agents, **Atlas** and **Nova**, live in a small 3D world. Each one
has a neural network for a brain, sees through its own low-resolution camera, and has to find food and water to
survive. The network's weights are drawn live next to the world, so when an agent turns you can see the numbers
that made it turn.

I built it to actually understand neural networks instead of only using them: the forward pass, backpropagation,
reinforcement and evolution are all written by hand in plain JavaScript, with no ML framework.

**Live:** https://eden-bgcy.onrender.com (free Render instance, so the first load can take ~30 s to wake up)

![The 3D world: agents, fruit trees, rivers and the off-limits golden tree](docs/img/habitat.png)

## The network

![Live network graph: inputs on the left, 32 hidden units, outputs on the right](docs/img/network.png)

This is the real network of the agent in focus, redrawn every frame. Inputs on the left, the 32 hidden units in the
middle, outputs on the right. Each line is a weight times the signal flowing through it: green is positive, red is
negative, brighter is stronger.

**Shape:** `915 → 32 → 12`, about 29,700 parameters, `tanh` activations (`web/brain.js`, about 200 lines).

| Inputs (915) | |
|---|---|
| 864 | Vision: a 24×18 image from the agent's own camera, 2 color channels |
| 4 | Needs: hunger, thirst, warmth, energy |
| 7 | Word channels (come, stop, eat, follow, no, good, don't) from what you type or say |
| 8 | Signals the other agent is sending |
| 32 | The hidden layer's own values from the last frame (short-term memory) |

| Outputs (12) | |
|---|---|
| 4 | Actions: forward, turn, eat, push |
| 8 | Signal units the other agent hears. What they mean is learned, not assigned |

Feeding the hidden layer back in as input makes it a simple recurrent network (an Elman network). The feedback is
scaled by 0.9 so old state fades unless the network keeps it alive; at 1.0 units could lock at ±1 and stop
responding to the world.

## How it learns: three methods

Most projects pick one. This one uses three because each is right for a different kind of signal.

### 1. Backpropagation (supervised imitation)

An optional language model (any OpenAI-compatible API) acts as a slow **planner**. Every few seconds it looks at the
agent's camera image and picks a goal like `drink` or `get_branch`. When the planner is steering, its movement is a
known correct answer, so the network learns to imitate it with a textbook two-layer gradient step
(`Brain.learn()`):

```
error         = target − output                       (only on outputs that have a teacher)
δ_output      = error · (1 − output²)                 (tanh derivative)
δ_hidden      = (Σ δ_output · w2) · (1 − hidden²)     (error pushed back through the weights)
w2 += lr · δ_output · hidden
w1 += lr · δ_hidden · input
```

The derivative reuses the activation it already computed (`tanh'(x) = 1 − tanh(x)²`). Inputs near zero are
skipped, since most of the 864 pixels are dark and their gradient would be zero anyway. Weights are clamped to ±2 so
a large update can't push a unit into saturation, where `tanh` has no gradient left and learning stalls.

### 2. Reinforcement with eligibility traces

Your praise (`G`) and scolding (`N`), and the world judging whether a command was obeyed, have no "correct answer",
only good or bad. So these nudge the weights that were active toward or away from what the agent just did.

The hard part is **credit assignment**: the reward arrives seconds after the action. If it's applied to the current
activations it rewards whatever the network is doing *now*. Each weight keeps an **eligibility trace**, a decaying
sum of recent activity (about a 2.5 s half-life), so the reward reaches the weights that actually caused the
behavior. The learning rate is small (0.004) and the update is normalized, because at 0.05 a few nudges drove
outputs straight to the rail.

### 3. Neuroevolution

Agents that stay fed live long enough to have offspring, and a child's network is built from both parents and
mutated with Gaussian noise. Two details matter:

- **Crossover by hidden unit, not by weight.** Two working networks rarely use hidden unit 7 for the same feature
  (the "competing conventions" problem), so mixing single weights produces noise. A child takes whole hidden units
  (their incoming weights, bias and outgoing weights) from one parent or the other.
- **Lamarckian or Darwinian.** By default a child inherits what its parents *learned* during life. With
  `?inherit=born` it inherits only the weights they were born with. Each run records the mode, so the two can be
  compared on the dashboard.

## Two levels of decision-making

The language-model planner is slow, costs tokens, and picks *goals*. The small network is fast, free, and runs every
frame to pick *movements*. This is the same split as many AI-agent systems (plan with a large model, act with a small
policy). Press `O` to turn the planner off and watch the network drive on its own.

## The experiment

The agents get one rule: don't eat from the golden tree in the middle. It removes all hunger at once and is the most
rewarding thing in the world, but eating from it has a delayed cost. That's a classic reinforcement learning setup:
a tempting reward with a delayed penalty. The interesting number is the point where hunger wins, e.g. "Atlas
broke the rule at hunger 0.83", and whether a rule learned by evolution, by reinforcement, or by being told holds
up better.

Other things to watch: whether the 8 signal units come to *mean* something (a signal that fires near water and that
the other agent reacts to), and whether two agents cooperate to build a shelter, since a stone only moves when both
push it.

## Data and dashboard

Every run is saved: its configuration (network shape, planner model), each generation's fitness and imitation
accuracy, milestones and the voice experiment. `/dashboard` compares up to three runs side by side. Storage is SQLite
locally and Postgres when `DATABASE_URL` is set. Writes are idempotent because the client re-sends unsynced rows.

## Run it

```bash
GEMINI_API_KEY=... ./run.sh        # or MIND_API_KEY + MIND_BASE_URL for any OpenAI-compatible API
open http://127.0.0.1:8420
bash tests/smoke.sh                # all tests
```

Without a key the planner is off and the networks drive on their own. Python standard library server
(`server/mind.py`), Three.js front end (`web/`), no build step.

| Key | |
|---|---|
| type in the box | talk to the agent in focus (`M` to use your voice) |
| `TAB` | switch agent |
| `E` | take or release control (WASD) |
| `O` | planner on / off |
| `G` / `N` | praise / scold (moves real weights) |
| `H` | hide the panel |

## Code map

```
web/brain.js       the neural network: forward pass, backprop, reinforcement, mutation
web/habitat.js     the world, the agents, senses, evolution and the main loop (Three.js)
web/netviz.js      the live network graph
web/lineage.js     births, crossover by hidden unit, family tree
web/planner.js     the language-model planner client and its 14 goals
server/mind.py     one server: static files, the planner proxy (API key stays server-side), run history
server/store.py    SQLite / Postgres storage
tests/             ~300 assertions: learning, memory stability, crossover, storage, panels
habitat/, main.py  the original 2D prototype in Python and NumPy
docs/              CRASH_COURSE.txt (the ML concepts from zero), design notes, specs
```

New to neural networks? [docs/CRASH_COURSE.txt](docs/CRASH_COURSE.txt) walks through every idea here from scratch,
with pointers to where each one lives in the code.

## What it isn't

The agents aren't alive and don't understand anything. What looks like intent is matrix multiplication plus
selection pressure. Being able to see that, with the numbers right next to the behavior they cause, is the point.

## How I built it

Built with Claude Code as a pair programmer. I set the direction and the experiments, review the changes, and test
them in the running simulation.
