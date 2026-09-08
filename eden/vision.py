"""Sight — a fan of rays, not a camera.

The obvious "computer vision" choice is to render the world to pixels and feed
them to a CNN. That is more realistic and it is the WRONG call here, for two
reasons.

First: legibility. You can draw rays on the screen. A viewer sees exactly what
the creature sees, at the same moment, and can tell when it is looking at fruit
versus at a wall. A convolutional stack over pixels is a black box, which
defeats a project whose entire purpose is showing people how this works.

Second: cost. Rendering a retina per creature per frame is the thing that turns
a smooth simulation into a slideshow. Rays are a few dozen intersection tests.

Each ray reports how far it reached and what it found, one-hot by kind. So a
creature does not receive "food" as a concept — it receives a number on a
channel, and any meaning is something evolution has to build.
"""

import math
import numpy as np

from .world import KIND_NAMES

N_RAYS = 11
FOV = math.radians(120)
RANGE = 240.0
N_KINDS = len(KIND_NAMES)
# distance + one channel per kind
PER_RAY = 1 + N_KINDS
VISION_SIZE = N_RAYS * PER_RAY


def _ray_hit(ox, oy, dx, dy, thing, max_t):
    """Nearest intersection of a ray with a circle, or None.

    Standard quadratic. Returns the near root only when it is in front of the
    creature and inside range — a creature should not see something behind its
    own head, which is what happens if you forget to reject negative t.
    """
    cx, cy = thing.x - ox, thing.y - oy
    proj = cx * dx + cy * dy
    if proj < 0:
        return None
    perp2 = (cx * cx + cy * cy) - proj * proj
    r2 = thing.r * thing.r
    if perp2 > r2:
        return None
    t = proj - math.sqrt(r2 - perp2)
    if t < 0 or t > max_t:
        return None
    return t


def look(creature, world):
    """(vector, rays) — the senses, plus geometry for drawing."""
    out = np.zeros(VISION_SIZE)
    rays = []
    others = [t for t in world.visible() if t is not creature]

    for i in range(N_RAYS):
        frac = (i / (N_RAYS - 1)) - 0.5 if N_RAYS > 1 else 0.0
        ang = creature.heading + frac * FOV
        dx, dy = math.cos(ang), math.sin(ang)

        best_t, best_kind = RANGE, None
        for t in others:
            hit = _ray_hit(creature.x, creature.y, dx, dy, t, best_t)
            if hit is not None:
                best_t, best_kind = hit, t.kind

        # Walls: treat the world edge as something you can see, or creatures
        # never learn the garden has an end and spend their lives grinding
        # along it.
        for wall_t in _edge_hits(creature.x, creature.y, dx, dy, world):
            if wall_t < best_t:
                best_t, best_kind = wall_t, 3   # WALL

        base = i * PER_RAY
        # Near = 1, far = 0. Inverted because "how close is it" is the useful
        # signal, and it keeps every input in [0, 1].
        out[base] = 1.0 - (best_t / RANGE)
        if best_kind is not None:
            out[base + 1 + best_kind] = 1.0
        rays.append((ang, best_t, best_kind))

    return out, rays


def _edge_hits(ox, oy, dx, dy, world):
    ts = []
    if dx > 1e-9:
        ts.append((world.w - ox) / dx)
    elif dx < -1e-9:
        ts.append(-ox / dx)
    if dy > 1e-9:
        ts.append((world.h - oy) / dy)
    elif dy < -1e-9:
        ts.append(-oy / dy)
    return [t for t in ts if 0 < t <= RANGE]
