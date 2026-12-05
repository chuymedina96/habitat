"""The Garden — what exists, and what the rules are.

Continuous 2D space rather than a grid. A grid makes vision trivial (look up
the neighbouring cell) and the creatures never have to learn to aim. Continuous
space means bearing and distance are real problems, which is what makes the
learned behaviour worth watching.
"""

import math
import numpy as np

FOOD, WATER, TREE, WALL, CREATURE = 0, 1, 2, 3, 4
KIND_NAMES = ["food", "water", "tree", "wall", "creature"]


class Thing:
    __slots__ = ("x", "y", "r", "kind", "alive")

    def __init__(self, x, y, r, kind):
        self.x, self.y, self.r, self.kind = x, y, r, kind
        self.alive = True


class World:
    def __init__(self, w=900, h=650, n_food=26, n_water=6, seed=None):
        self.w, self.h = w, h
        self.rng = np.random.default_rng(seed)
        self.tick = 0
        self.things = []
        self.creatures = []

        for _ in range(n_food):
            self._spawn(FOOD, 7)
        for _ in range(n_water):
            self._spawn(WATER, 15)

        # One Tree, dead centre, unmissable. The story needs a thing that is
        # both attractive and off-limits — and mechanically that is the whole
        # experiment: a food source with a consequence attached.
        self.tree = Thing(w / 2, h / 2, 26, TREE)
        self.things.append(self.tree)

    def _spawn(self, kind, r, margin=40):
        t = Thing(float(self.rng.uniform(margin, self.w - margin)),
                  float(self.rng.uniform(margin, self.h - margin)), r, kind)
        self.things.append(t)
        return t

    def add_creature(self, c):
        self.creatures.append(c)

    def visible(self):
        """Everything a ray could hit."""
        return [t for t in self.things if t.alive] + \
               [c for c in self.creatures if c.alive]

    def consume(self, thing):
        """Eat it. Food regrows elsewhere so the world doesn't run empty —
        an environment that strips bare stops teaching anything after a minute."""
        if thing.kind == FOOD:
            thing.alive = False
            self._spawn(FOOD, 7)
        return thing.kind

    def step(self, controls=None):
        """controls: {creature: (forward, turn, eat)} for anyone being driven."""
        self.tick += 1
        controls = controls or {}
        for c in self.creatures:
            if c.alive:
                c.step(self, controls.get(c))
