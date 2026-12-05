"""Habitat — a garden you can watch, or step into.

    python main.py                 play
    python main.py --train 40      evolve 40 generations headless, then play

    TAB  switch creature      E      take/release control
    WASD or arrows  move      SPACE  eat
    N    next generation      R      reset
    V    toggle vision rays   F      fast-forward     P  pause     ESC quit

Taking control does NOT stop the brain. It keeps reading the world and choosing
actions, and the panel shows what it wanted to do next to what you did. Driving
a creature while watching its brain disagree with you is the most direct way to
feel what the network is actually for.
"""

import argparse
import asyncio
import sys

import numpy as np
import pygame

from habitat.agent import Creature
from habitat.render import PANEL_H, bake_ground, bake_static_things, draw_panel, draw_scene
from habitat.world import World

W, H = 1100, 620            # garden
SCREEN_H = H + PANEL_H


def new_generation(seed, brains=None):
    world = World(W, H, n_food=30, n_water=7, seed=seed)
    atlas = Creature("Atlas", W * 0.28, H * 0.5, world,
                    brain=brains[0] if brains else None, colour=(232, 198, 128))
    nova = Creature("Nova", W * 0.72, H * 0.5, world,
                   brain=brains[1] if brains else None, colour=(198, 156, 216))
    atlas.heading, nova.heading = 0.0, np.pi
    world.add_creature(atlas)
    world.add_creature(nova)
    return world, [atlas, nova]


def evolve(generations, ticks=2200, seed=0, verbose=True):
    """Neuroevolution with elitism. See README for why one child is unmutated."""
    rng = np.random.default_rng(seed)
    best, best_fitness = None, None
    for gen in range(generations):
        brains = [best.copy(), best.copy().mutate(rng=rng)] if best is not None else None
        world, creatures = new_generation(seed + gen, brains)
        for _ in range(ticks):
            world.step()
            if not any(c.alive for c in creatures):
                break
        champ = max(creatures, key=lambda c: c.fitness)
        if best_fitness is None or champ.fitness > best_fitness:
            best, best_fitness = champ.brain.copy(), champ.fitness
        if verbose:
            print(f"  gen {gen:>3}  fitness {champ.fitness:>6}  age {champ.age:>5}  "
                  f"ate {champ.eaten:>3}  drank {champ.drunk:>3}"
                  + ("   [tree]" if champ.ate_from_tree else "")
                  + ("  *best*" if champ.fitness == best_fitness else ""))
    return best


def read_keys(keys):
    """Held keys → the same (forward, turn, eat) a brain would produce.

    Deliberately the same channel: the player is not a special case with its own
    movement code, it is another source for three numbers. That keeps human and
    network exactly comparable, which is the point of the panel.
    """
    fwd = 1.0 if (keys[pygame.K_w] or keys[pygame.K_UP]) else 0.0
    turn = ((1.0 if (keys[pygame.K_d] or keys[pygame.K_RIGHT]) else 0.0)
            - (1.0 if (keys[pygame.K_a] or keys[pygame.K_LEFT]) else 0.0))
    eat = 1.0 if keys[pygame.K_SPACE] else 0.0
    return fwd, turn, eat


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", type=int, default=0)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args(sys.argv[1:] if len(sys.argv) > 1 else [])

    seed_brain = None
    if args.train:
        print(f"evolving {args.train} generations…")
        seed_brain = evolve(args.train, seed=args.seed)
        print("done — opening the garden\n")

    pygame.init()
    screen = pygame.display.set_mode((W, SCREEN_H))
    pygame.display.set_caption("Habitat")
    clock = pygame.time.Clock()
    fonts = (pygame.font.SysFont("Helvetica", 20, bold=True),
             pygame.font.SysFont("Helvetica", 14),
             pygame.font.SysFont("Helvetica", 12))

    rng = np.random.default_rng(args.seed)
    gen = 0
    brains = ([seed_brain.copy(), seed_brain.copy().mutate(rng=rng)]
              if seed_brain else None)
    world, creatures = new_generation(args.seed, brains)

    # Baked once per generation, not per frame. This is the whole performance
    # story — see habitat/render.py.
    ground = bake_static_things(bake_ground(W, H, args.seed + gen), world)

    focus, driving, paused, fast, rays = 0, False, False, False, True
    view = screen.subsurface((0, 0, W, H))

    while True:
        for e in pygame.event.get():
            if e.type == pygame.QUIT:
                pygame.quit(); return
            if e.type != pygame.KEYDOWN:
                continue
            if e.key in (pygame.K_ESCAPE, pygame.K_q):
                pygame.quit(); return
            elif e.key == pygame.K_TAB:
                creatures[focus].player = False
                focus = (focus + 1) % len(creatures)
                creatures[focus].player = driving
            elif e.key == pygame.K_e:
                driving = not driving
                creatures[focus].player = driving
            elif e.key == pygame.K_p:
                paused = not paused
            elif e.key == pygame.K_f:
                fast = not fast
            elif e.key == pygame.K_v:
                rays = not rays
            elif e.key in (pygame.K_n, pygame.K_r):
                if e.key == pygame.K_n:
                    gen += 1
                    champ = max(creatures, key=lambda c: c.fitness)
                    brains = [champ.brain.copy(), champ.brain.copy().mutate(rng=rng)]
                else:
                    gen, brains = 0, None
                world, creatures = new_generation(args.seed + gen, brains)
                ground = bake_static_things(bake_ground(W, H, args.seed + gen), world)
                driving = False

        if not paused:
            keys = pygame.key.get_pressed()
            me = creatures[focus]
            for _ in range(10 if fast else 1):
                ctrl = {me: read_keys(keys)} if (driving and me.alive) else None
                world.step(ctrl)

        draw_scene(view, ground, world, creatures[focus], rays)
        draw_panel(screen, fonts, creatures[focus], gen, H, W, clock.get_fps())
        pygame.display.flip()
        clock.tick(60)
        # Hands control back to the browser. Without this the tab locks up and
        # the page never paints — on desktop it costs nothing.
        await asyncio.sleep(0)


if __name__ == "__main__":
    asyncio.run(main())
