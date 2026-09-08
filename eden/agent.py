"""A creature: a body, a brain, and the needs that give behaviour a reason.

Without hunger and thirst there is no pressure and nothing to select for — a
net with nothing to lose wanders forever and every run looks the same. Needs
are what turn random weights into a fitness landscape.
"""

import math
import numpy as np

from .brain import Brain
from .vision import VISION_SIZE, look
from .world import FOOD, TREE, WATER

# Senses: what the rays saw, plus how the creature feels. Interoception matters —
# a creature that cannot feel its own hunger cannot learn to prioritise.
N_INTERNAL = 3          # hunger, thirst, energy
N_SENSES = VISION_SIZE + N_INTERNAL
N_HIDDEN = 24
N_ACTIONS = 3           # forward, turn, eat

MAX_SPEED = 2.4
TURN_RATE = 0.13


class Creature:
    def __init__(self, name, x, y, world, brain=None, colour=(230, 200, 120)):
        self.name = name
        self.x, self.y = float(x), float(y)
        self.heading = 0.0
        self.r = 11
        self.colour = colour
        self.alive = True

        self.brain = brain or Brain(N_SENSES, N_HIDDEN, N_ACTIONS)
        self.hunger = 0.35
        self.thirst = 0.35
        self.energy = 1.0
        self.age = 0
        self.eaten = 0
        self.drunk = 0
        self.ate_from_tree = False
        self.rays = []
        self.kind = 4       # CREATURE — so others can see it
        # When a human takes over, the brain KEEPS THINKING. Its outputs are
        # shown greyed beside yours, so you can see what it would have done —
        # which teaches far more than freezing it would.
        self.player = False
        self.intent = (0.0, 0.0, 0.0)

    # ── the loop ─────────────────────────────────────────────────────────
    def step(self, world, control=None):
        senses, self.rays = look(self, world)
        state = np.concatenate([senses, [self.hunger, self.thirst, self.energy]])
        forward, turn, eat = self.brain.think(state)
        self.intent = (float(forward), float(turn), float(eat))
        if control is not None:
            forward, turn, eat = control

        self.heading += float(turn) * TURN_RATE
        # Only forward. Reverse would let a creature solve everything by
        # backing away, and the interesting behaviour is approach.
        speed = max(0.0, float(forward)) * MAX_SPEED
        self.x = min(max(self.x + math.cos(self.heading) * speed, self.r),
                     world.w - self.r)
        self.y = min(max(self.y + math.sin(self.heading) * speed, self.r),
                     world.h - self.r)

        if eat > 0.3:
            self._try_eat(world)

        # Moving costs more than standing. Without that, flooring the throttle
        # is free and every creature evolves into a pinball.
        self.hunger = min(1.0, self.hunger + 0.0011 + speed * 0.00035)
        self.thirst = min(1.0, self.thirst + 0.0014)
        self.energy = max(0.0, 1.0 - 0.5 * (self.hunger + self.thirst))
        self.age += 1

        if self.hunger >= 1.0 or self.thirst >= 1.0:
            self.alive = False

    def _try_eat(self, world):
        for t in world.visible():
            if t is self or not getattr(t, "alive", True):
                continue
            if math.hypot(t.x - self.x, t.y - self.y) > self.r + t.r + 4:
                continue
            if t.kind == FOOD:
                world.consume(t)
                self.hunger = max(0.0, self.hunger - 0.34)
                self.eaten += 1
            elif t.kind == WATER:
                self.thirst = max(0.0, self.thirst - 0.5)
                self.drunk += 1
            elif t.kind == TREE:
                # The Tree feeds you completely and marks you permanently.
                # Nothing punishes it in v1 — the consequence is the next
                # experiment, and inventing one now would prejudge it.
                self.hunger = 0.0
                self.ate_from_tree = True
            return

    @property
    def fitness(self):
        """Staying alive, with eating as the tiebreak.

        Age first because survival is the actual objective; counting only food
        selects for creatures that gorge and then die of thirst.
        """
        return self.age + 12 * self.eaten + 12 * self.drunk
