"""Drawing — the world on the left, the mind on the right.

The brain panel is not decoration; it is the deliverable. Anyone can show a dot
chasing another dot. Showing the numbers that CAUSED it, updating live beside
the behaviour, is the thing that turns a demo into an explanation.
"""

import math
import pygame

from .world import CREATURE, FOOD, TREE, WALL, WATER

BG = (18, 22, 20)
PANEL = (13, 16, 15)
INK = (232, 238, 234)
DIM = (120, 132, 126)

COLOURS = {FOOD: (214, 74, 62), WATER: (74, 150, 214),
           TREE: (222, 178, 64), WALL: (60, 68, 64), CREATURE: (200, 200, 210)}

PANEL_W = 300


def draw_world(surf, world, focus):
    surf.fill(BG)

    # Rays first, under everything, so they read as a sense and not as geometry.
    if focus and focus.alive:
        for ang, dist, kind in focus.rays:
            ex = focus.x + math.cos(ang) * dist
            ey = focus.y + math.sin(ang) * dist
            col = COLOURS.get(kind, (52, 60, 55))
            pygame.draw.line(surf, col, (focus.x, focus.y), (ex, ey), 1)

    for t in world.things:
        if not t.alive:
            continue
        if t.kind == TREE:
            pygame.draw.circle(surf, (46, 78, 52), (int(t.x), int(t.y)), t.r + 9)
            pygame.draw.circle(surf, COLOURS[TREE], (int(t.x), int(t.y)), t.r)
            pygame.draw.circle(surf, (255, 228, 150), (int(t.x), int(t.y)), t.r, 2)
        else:
            pygame.draw.circle(surf, COLOURS[t.kind], (int(t.x), int(t.y)), t.r)

    for c in world.creatures:
        if not c.alive:
            continue
        pygame.draw.circle(surf, c.colour, (int(c.x), int(c.y)), c.r)
        # A nose, so heading is visible. Without it you cannot tell whether a
        # creature is approaching food or drifting past it.
        pygame.draw.line(surf, (25, 28, 26), (c.x, c.y),
                         (c.x + math.cos(c.heading) * (c.r + 7),
                          c.y + math.sin(c.heading) * (c.r + 7)), 3)
        if c.ate_from_tree:
            pygame.draw.circle(surf, COLOURS[TREE], (int(c.x), int(c.y)), c.r + 4, 2)


def _bar(surf, x, y, w, h, frac, col):
    pygame.draw.rect(surf, (38, 44, 40), (x, y, w, h), border_radius=3)
    pygame.draw.rect(surf, col, (x, y, max(1, int(w * max(0, min(1, frac)))), h),
                     border_radius=3)


def draw_brain(surf, font, small, creature, world, gen, x0):
    pygame.draw.rect(surf, PANEL, (x0, 0, PANEL_W, surf.get_height()))
    if not creature:
        return
    y = 16
    surf.blit(font.render(creature.name, True, INK), (x0 + 16, y)); y += 30

    for label, val, col in (
        ("hunger", creature.hunger, (214, 74, 62)),
        ("thirst", creature.thirst, (74, 150, 214)),
        ("energy", creature.energy, (120, 200, 130)),
    ):
        surf.blit(small.render(label, True, DIM), (x0 + 16, y))
        _bar(surf, x0 + 78, y + 3, 190, 9, val, col)
        y += 20

    y += 8
    for line in (f"gen {gen}   age {creature.age}",
                 f"ate {creature.eaten}   drank {creature.drunk}",
                 "TOUCHED THE TREE" if creature.ate_from_tree else ""):
        if line:
            surf.blit(small.render(line, True, DIM), (x0 + 16, y)); y += 18

    y += 14
    surf.blit(small.render("BRAIN", True, DIM), (x0 + 16, y)); y += 18

    b = creature.brain
    # Inputs are drawn as a grid rather than a row: 69 of them in a line would
    # be a pixel each and read as noise.
    _grid(surf, x0 + 16, y, b.a_in, cols=12, cell=9, gap=2)
    y += 9 * ((len(b.a_in) + 11) // 12) + 22
    surf.blit(small.render("hidden", True, DIM), (x0 + 16, y)); y += 16
    _grid(surf, x0 + 16, y, b.a_hidden, cols=12, cell=13, gap=3)
    y += 13 * ((len(b.a_hidden) + 11) // 12) + 26

    labels = ["forward", "turn", "eat"]
    surf.blit(small.render("actions", True, DIM), (x0 + 16, y)); y += 18
    for name, val in zip(labels, b.a_out):
        surf.blit(small.render(name, True, INK), (x0 + 16, y))
        mid = x0 + 150
        # Signed, drawn from a centre line: "turn left" and "turn right" are
        # different actions and a 0..1 bar hides that completely.
        pygame.draw.line(surf, (60, 68, 64), (mid, y - 2), (mid, y + 13))
        wdt = int(abs(val) * 110)
        col = (120, 200, 130) if val >= 0 else (214, 110, 90)
        pygame.draw.rect(surf, col,
                         (mid if val >= 0 else mid - wdt, y + 1, wdt, 9),
                         border_radius=2)
        y += 22


def _grid(surf, x, y, values, cols, cell, gap):
    for i, v in enumerate(values):
        cx = x + (i % cols) * (cell + gap)
        cy = y + (i // cols) * (cell + gap)
        m = max(0.0, min(1.0, abs(float(v))))
        # Green for positive, red for negative — sign is information, and a
        # single-brightness heatmap throws half of it away.
        col = (int(30 + 190 * m), int(38 + 150 * m), int(34 + 60 * m)) if v >= 0 \
            else (int(30 + 190 * m), int(38 + 40 * m), int(34 + 50 * m))
        pygame.draw.rect(surf, col, (cx, cy, cell, cell), border_radius=2)
