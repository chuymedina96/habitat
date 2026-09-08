"""Drawing — a garden scene up top, the mind along the bottom.

PERFORMANCE, first, because it dictates the structure:

The grass, its texture, the shoreline of every pool and the shadow under every
object never change. Redrawing them 60 times a second is thousands of pygame
calls a frame to produce an identical image. So the static world is BAKED ONCE
into a Surface at startup and blitted whole — one operation instead of
thousands. Only creatures, rays and fruit are drawn live.

That single decision is the difference between ~20fps and a locked 60, and it
is why the scene can afford to look like something rather than like circles.
"""

import math
import random

import pygame

from .world import CREATURE, FOOD, TREE, WALL, WATER

# A garden at golden hour rather than a debug view. Warm greens, deep shade.
GRASS = (58, 92, 54)
GRASS_2 = (66, 104, 60)
SHADE = (38, 62, 38)
WATER_C = (58, 122, 156)
WATER_LIP = (86, 158, 186)
FRUIT = (206, 62, 54)
FRUIT_HI = (240, 128, 110)
TREE_TRUNK = (92, 66, 44)
TREE_LEAF = (74, 126, 66)
TREE_GOLD = (232, 186, 72)

PANEL_BG = (16, 19, 17)
PANEL_EDGE = (34, 40, 36)
INK = (234, 240, 236)
DIM = (126, 138, 130)

PANEL_H = 240
RAY_COLOURS = {FOOD: (226, 96, 86), WATER: (96, 176, 210), TREE: (240, 206, 110),
               WALL: (96, 104, 98), CREATURE: (214, 190, 240)}


def bake_ground(w, h, seed=7):
    """The static scene, drawn once. See the module note."""
    rng = random.Random(seed)
    surf = pygame.Surface((w, h)).convert()
    surf.fill(GRASS)

    # Tufts. Enough for texture, few enough to bake fast.
    for _ in range(1400):
        x, y = rng.randrange(w), rng.randrange(h)
        c = GRASS_2 if rng.random() < 0.6 else SHADE
        pygame.draw.line(surf, c, (x, y), (x + rng.randint(-1, 1), y - rng.randint(2, 5)))

    # Soft darkening at the edges so the garden feels enclosed rather than cropped.
    edge = pygame.Surface((w, h), pygame.SRCALPHA)
    for i in range(70):
        a = int(70 * (1 - i / 70))
        pygame.draw.rect(edge, (12, 24, 14, a), (i, i, w - 2 * i, h - 2 * i), 1)
    surf.blit(edge, (0, 0))
    return surf


def bake_static_things(ground, world):
    """Water and the Tree onto the baked ground — neither ever moves."""
    for t in world.things:
        if t.kind == WATER:
            pygame.draw.circle(ground, (30, 60, 74), (int(t.x), int(t.y) + 3), t.r + 3)
            pygame.draw.circle(ground, WATER_C, (int(t.x), int(t.y)), t.r)
            pygame.draw.circle(ground, WATER_LIP, (int(t.x), int(t.y)), t.r, 2)
            pygame.draw.circle(ground, (160, 205, 225),
                               (int(t.x - t.r * .3), int(t.y - t.r * .35)), max(2, t.r // 5))
    tr = world.tree
    pygame.draw.ellipse(ground, (30, 50, 32),
                        (tr.x - tr.r - 14, tr.y + tr.r - 8, (tr.r + 14) * 2, 20))
    pygame.draw.rect(ground, TREE_TRUNK, (tr.x - 7, tr.y - 4, 14, tr.r + 16),
                     border_radius=4)
    for dx, dy, r in ((-20, -14, 26), (20, -14, 26), (0, -30, 28), (0, -8, 24)):
        pygame.draw.circle(ground, TREE_LEAF, (int(tr.x + dx), int(tr.y + dy)), r)
    for dx, dy in ((-14, -20), (12, -24), (-2, -34), (18, -6), (-20, -4)):
        pygame.draw.circle(ground, TREE_GOLD, (int(tr.x + dx), int(tr.y + dy)), 5)
        pygame.draw.circle(ground, (255, 236, 170), (int(tr.x + dx - 1), int(tr.y + dy - 1)), 2)
    return ground


def draw_scene(surf, ground, world, focus, show_rays=True):
    surf.blit(ground, (0, 0))

    if show_rays and focus and focus.alive:
        # One translucent layer for all rays: alpha blending per-line onto the
        # display is slow, and this way the fan reads as a cone of attention.
        fan = pygame.Surface(surf.get_size(), pygame.SRCALPHA)
        for ang, dist, kind in focus.rays:
            col = RAY_COLOURS.get(kind, (150, 170, 155))
            pygame.draw.line(fan, (*col, 70), (focus.x, focus.y),
                             (focus.x + math.cos(ang) * dist,
                              focus.y + math.sin(ang) * dist), 2)
        surf.blit(fan, (0, 0))

    for t in world.things:
        if not t.alive or t.kind != FOOD:
            continue
        pygame.draw.circle(surf, (34, 56, 36), (int(t.x), int(t.y) + 3), t.r)
        pygame.draw.circle(surf, FRUIT, (int(t.x), int(t.y)), t.r)
        pygame.draw.circle(surf, FRUIT_HI, (int(t.x - 2), int(t.y - 2)), max(2, t.r // 3))

    for c in world.creatures:
        if not c.alive:
            pygame.draw.circle(surf, (58, 62, 58), (int(c.x), int(c.y)), c.r, 2)
            continue
        pygame.draw.ellipse(surf, (32, 52, 34),
                            (c.x - c.r, c.y + c.r - 5, c.r * 2, 9))
        if c.player:
            # A ring so you never lose the one you're driving.
            pygame.draw.circle(surf, (255, 244, 190), (int(c.x), int(c.y)), c.r + 7, 2)
        pygame.draw.circle(surf, c.colour, (int(c.x), int(c.y)), c.r)
        pygame.draw.circle(surf, (255, 255, 255, 60),
                           (int(c.x - 3), int(c.y - 4)), max(2, c.r // 3))
        hx = c.x + math.cos(c.heading) * (c.r + 6)
        hy = c.y + math.sin(c.heading) * (c.r + 6)
        pygame.draw.line(surf, (28, 32, 28), (c.x, c.y), (hx, hy), 3)
        if c.ate_from_tree:
            pygame.draw.circle(surf, TREE_GOLD, (int(c.x), int(c.y)), c.r + 3, 2)


def _bar(surf, x, y, w, h, frac, col):
    pygame.draw.rect(surf, (40, 46, 42), (x, y, w, h), border_radius=4)
    pygame.draw.rect(surf, col, (x, y, max(2, int(w * max(0, min(1, frac)))), h),
                     border_radius=4)


def _grid(surf, x, y, values, cols, cell, gap):
    for i, v in enumerate(values):
        cx, cy = x + (i % cols) * (cell + gap), y + (i // cols) * (cell + gap)
        m = max(0.0, min(1.0, abs(float(v))))
        col = ((int(26 + 60 * m), int(34 + 180 * m), int(30 + 80 * m)) if v >= 0
               else (int(26 + 200 * m), int(34 + 40 * m), int(30 + 50 * m)))
        pygame.draw.rect(surf, col, (cx, cy, cell, cell), border_radius=2)


def draw_panel(screen, fonts, creature, gen, y0, w, fps):
    """The mind, along the bottom, under the scene it is causing."""
    font, small, tiny = fonts
    pygame.draw.rect(screen, PANEL_BG, (0, y0, w, PANEL_H))
    pygame.draw.line(screen, PANEL_EDGE, (0, y0), (w, y0), 2)
    if not creature:
        return

    x = 20
    y = y0 + 16
    tag = "  ← YOU" if creature.player else ""
    screen.blit(font.render(creature.name + tag, True,
                            (255, 244, 190) if creature.player else INK), (x, y))
    y += 30
    for label, val, col in (("hunger", creature.hunger, (214, 84, 70)),
                            ("thirst", creature.thirst, (84, 158, 214)),
                            ("energy", creature.energy, (128, 205, 138))):
        screen.blit(small.render(label, True, DIM), (x, y))
        _bar(screen, x + 62, y + 3, 150, 10, val, col)
        y += 22
    y += 4
    screen.blit(tiny.render(f"gen {gen}   age {creature.age}", True, DIM), (x, y)); y += 16
    screen.blit(tiny.render(f"ate {creature.eaten}   drank {creature.drunk}", True, DIM), (x, y))
    y += 16
    if creature.ate_from_tree:
        screen.blit(tiny.render("TOUCHED THE TREE", True, TREE_GOLD), (x, y))

    # Inputs
    bx = 250
    screen.blit(tiny.render("WHAT IT SEES  (69 inputs)", True, DIM), (bx, y0 + 16))
    _grid(screen, bx, y0 + 34, creature.brain.a_in, cols=24, cell=7, gap=2)

    # Hidden
    hx = 250
    hy = y0 + 34 + 9 * ((len(creature.brain.a_in) + 23) // 24) + 16
    screen.blit(tiny.render("HIDDEN  (24)", True, DIM), (hx, hy))
    _grid(screen, hx, hy + 18, creature.brain.a_hidden, cols=24, cell=13, gap=3)

    # Actions, with the brain's intent shown even while you drive.
    ax = 640
    screen.blit(tiny.render("WHAT THE BRAIN WANTS TO DO", True, DIM), (ax, y0 + 16))
    ay = y0 + 40
    for name, val in zip(("forward", "turn", "eat"), creature.intent):
        screen.blit(small.render(name, True, INK), (ax, ay))
        mid = ax + 92
        pygame.draw.line(screen, (56, 64, 58), (mid, ay - 2), (mid, ay + 14))
        wdt = int(abs(val) * 100)
        col = (128, 205, 138) if val >= 0 else (214, 110, 90)
        pygame.draw.rect(screen, col, (mid if val >= 0 else mid - wdt, ay + 1, wdt, 10),
                         border_radius=2)
        ay += 24
    if creature.player:
        screen.blit(tiny.render("you have the controls — the brain is still", True, DIM),
                    (ax, ay + 2))
        screen.blit(tiny.render("thinking; this is what it would have done", True, DIM),
                    (ax, ay + 16))

    # Legend / help
    lx = w - 268
    for i, line in enumerate((
        "TAB  switch     E  take control",
        "WASD / arrows   SPACE  eat",
        "N  next gen     R  reset",
        "V  rays         F  fast     P  pause",
    )):
        screen.blit(tiny.render(line, True, DIM), (lx, y0 + 18 + i * 17))
    screen.blit(tiny.render(f"{fps:>2.0f} fps", True, (70, 80, 74)), (lx, y0 + PANEL_H - 26))
