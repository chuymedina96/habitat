# Habitat 3D — spec sheet

**One line:** two characters walk a garden in real 3D, each with a neural network
for a brain, and you can drop into their heads and see the world through the same
camera their brain is looking at.

**Status:** v0 spec, written 2026-09-08. Supersedes the 2D pygame build.
**Stack:** Three.js (rendering) · Python + FastAPI + WebSocket (simulation and
brains) · numpy. No game engine, no build step beyond a static server.

---

## 1. What "realistic characters" actually means here

Worth stating plainly, because this is where the project either works or
disappoints.

**I cannot author realistic humans.** Rigged, skinned, animated character models
are made by artists in Blender over days. No amount of code produces one.

**But I don't have to.** There are free libraries of exactly these:

| source | what | licence |
|---|---|---|
| **Mixamo** (Adobe) | rigged humanoids + walk/idle/run animation clips | free |
| **Quaternius** | stylized low-poly characters | CC0 |
| **Ready Player Me** | generated avatars, GLB export | free tier |
| **Kenney** | props, nature, environment kits | CC0 |

So the plan is: **download a rigged GLB, drive its existing walk cycle from the
simulation.** That gets us a real figure — head, shoulders, arms that swing, feet
that plant — without an artist.

**What we will get:** stylized-realistic. Recognisably a person, properly lit and
shadowed, animated. The look of a good indie game.

**What we will not get:** skin pores and subsurface scattering. If that is the
bar, this project needs a character artist and a much bigger GPU budget, and I
would rather say so now than three days in.

---

## 2. The idea that justifies the whole rebuild

In the 2D build, vision was ray-casting. I chose that deliberately — pixels into
a CNN would have been a black box, and the point was legibility.

**3D inverts that argument.** A first-person camera renders what the creature
sees. That render *is* the network's input. So the black box becomes the thing
already on your screen:

> You are looking at the exact pixels the neural network is looking at, while
> watching the neurons those pixels are firing.

That is the demo. Everything else in this document exists to serve it.

---

## 3. Architecture

```
┌─ Python ──────────────────┐        ┌─ Browser ─────────────────┐
│  world state, physics     │  WS    │  Three.js scene           │
│  neural nets (numpy)      │◄──────►│  rigged GLB characters    │
│  evolution                │ 30/s   │  1st / 3rd person cameras │
│  fitness                  │        │  brain panel (DOM)        │
└───────────────────────────┘        └───────────────────────────┘
                                              │
                                     vision framebuffer
                                     (64×48 offscreen render)
                                              │
                                     ─────────┘ back to Python as senses
```

**Python keeps the brains.** That was the original ask and it stays true — the
network, the mutation, the selection all live in numpy where they are readable.

**The browser owns rendering**, because that is what browsers and GPUs are for.

**Why WebSocket at 30/s rather than 60:** state updates are small (two
transforms, some scalars) but vision frames are not. 30Hz halves the bandwidth
and is indistinguishable once positions are interpolated between frames on the
client.

---

## 4. Features

### 4.1 The garden
- **4.1.1** Ground plane, ~60×60 world units, low-poly terrain with gentle relief
- **4.1.2** Trees, rocks, grass tufts via **instanced meshes** — one draw call for
  hundreds of objects. This is the single biggest performance decision in the
  document; individually meshed grass is what kills frame rate.
- **4.1.3** Water pools with a simple animated normal map
- **4.1.4** **The Tree** at the centre — larger, golden fruit, its own light
- **4.1.5** Sky gradient, directional sun, soft shadows, mild fog for depth

### 4.2 The characters
- **4.2.1** Rigged GLB (Mixamo or Quaternius), one per creature, tinted differently
- **4.2.2** Animation clips: idle, walk, run, eat, die — driven by
  `AnimationMixer`, blended on speed
- **4.2.3** Head bone drives the first-person camera, so looking around is the
  character actually turning its head
- **4.2.4** Root motion comes from the simulation, not the clip — Python decides
  where the body is; the clip only decides how it looks getting there

### 4.3 Cameras — `C` cycles
- **4.3.1** **First person** — at the head bone, facing forward. This is the
  view the brain sees.
- **4.3.2** **Third person** — behind and above, follows with damping
- **4.3.3** **Free orbit** — for showing the garden to an audience
- **4.3.4** Smooth transitions between them, never a hard cut

### 4.4 Vision — the real computer-vision system
- **4.4.1** A second, tiny camera at the head renders to an **offscreen 64×48
  render target** every simulation tick
- **4.4.2** That buffer is downsampled, greyscaled + colour channels, flattened,
  and sent to Python as the network's input
- **4.4.3** The same buffer is drawn in the corner of the screen as a "what it
  sees" inset — small, pixelated, honest
- **4.4.4** 64×48 is chosen, not arbitrary: big enough to distinguish fruit from
  water from tree, small enough that 3,072 pixels × 3 channels stays a tractable
  input layer and a readable panel

### 4.5 The brain panel — fix what's cramped
The 2D panel packed everything into 240px and it showed. Redesign:
- **4.5.1** DOM/CSS overlay, not canvas-drawn — real typography, real spacing,
  and it reflows
- **4.5.2** Collapsible. `H` hides it entirely for a clean screenshot.
- **4.5.3** Three clear zones with room to breathe: **what it sees** (the vision
  inset), **what it's thinking** (layer activations), **what it wants** (action
  bars)
- **4.5.4** Hidden layer as a proper heat grid with hover-to-inspect a neuron
- **4.5.5** Needs as labelled bars, not stacked pixels

### 4.6 Play
- **4.6.1** `E` take control; WASD + mouse-look; brain keeps thinking and the
  panel shows what it wanted — **carried over from the 2D build, it is the best
  teaching moment in the project**
- **4.6.2** `SPACE` interact/eat
- **4.6.3** `TAB` switch creature, `N` next generation, `R` reset, `F` fast

### 4.7 Evolution
- **4.7.1** Unchanged in spirit: run, keep the best, mutate, repeat, **with
  elitism** (see the 2D build's bug — a champion was being lost every round)
- **4.7.2** Headless training mode with no renderer, so generations are fast
- **4.7.3** Save/load brains as `.npz`, so a good one survives a restart

---

## 5. Build order

| # | milestone | done when |
|---|---|---|
| **M1** | Three.js scene, terrain, lighting, orbit camera | the garden looks like a place |
| **M2** | Rigged character loaded, walk cycle, WASD control | you can walk around it |
| **M3** | Python ↔ WebSocket, two creatures driven by the server | the sim moves the bodies |
| **M4** | **First-person + offscreen vision → brain → behaviour** | **the loop closes. This is the product.** |
| **M5** | Brain panel, vision inset, camera cycling | you can see it think |
| **M6** | Evolution, save/load, fast training | it gets better while you watch |

M1–M4 is the demo. M5 is what makes it teach. M6 is what makes it worth
returning to.

---

## 6. Performance budget

Target **60fps at 1080p on an M-series Mac**, which sets hard limits:

- **Instanced meshes** for all vegetation — hundreds of objects, one draw call
- **Vision render target is 64×48**, rendered at simulation rate (30Hz), not
  frame rate. Rendering a full-res second camera every frame is the obvious way
  to destroy the budget.
- **Shadow map 1024², one directional light.** Point lights with shadows are
  where frame time disappears.
- **Interpolate positions** between the 30Hz network updates so movement is
  smooth at 60fps rather than stepping.
- Baked static geometry where possible — the 2D build got a 25× win from baking
  the background once, and the same principle applies.

---

## 7. Decisions worth defending

**Python keeps the brains.** It would be simpler to put everything in JS. But the
neural network is the subject of the project, and it stays in numpy where it is
readable and where the evolution code is eight lines you can point at.

**Pixels, not rays — now.** The opposite of the 2D decision, and for the same
underlying reason: legibility. In 2D, rays could be drawn and pixels could not.
In 3D the pixels *are* the picture, so the more realistic choice became the more
legible one.

**Free rigged assets, not procedural bodies.** A procedural humanoid I could
generate would look worse than a free Mixamo character and take ten times
longer. Not every problem is a code problem.

**Keep the take-control mechanic.** Driving a body while its brain disagrees with
you is the thing people remember. It survives the rewrite intact.

---

## 8. Open questions

1. **Which character asset?** Mixamo needs an Adobe login (free) and gives the
   most realistic result. Quaternius is CC0 and stylized. Chuy's call — it sets
   the entire visual tone.
2. **Does the Tree get a consequence yet?** Still deliberately unanswered from
   the 2D build. Punishment, or a new sense it did not have before? They teach
   different things.
3. **What crashed?** The 2D browser build was reported crashing and the cause was
   never identified. Probably irrelevant after the rewrite, but if it was the
   WASM runtime rather than our code, that is worth knowing before betting on the
   browser again.
