"""Eden — run the garden.

    python main.py              watch it
    python main.py --train 40   evolve 40 generations headless, then watch

Controls:  SPACE pause · TAB switch creature · N next generation · R reset
           F fast-forward · ESC quit
"""

import argparse
import sys

import numpy as np
import pygame

from eden.agent import Creature
from eden.render import PANEL_W, draw_brain, draw_world
from eden.world import World

W, H = 900, 650


def new_generation(seed, brains=None):
    """A fresh garden with Adam and Eve in it.

    Both start from the same parent when evolving, then mutate apart. Starting
    them from unrelated random brains would mean any difference between them is
    noise rather than divergence, and divergence is the interesting part.
    """
    world = World(W, H, seed=seed)
    rng = np.random.default_rng(seed)
    adam = Creature("Adam", W * 0.30, H * 0.5, world,
                    brain=brains[0] if brains else None, colour=(226, 196, 130))
    eve = Creature("Eve", W * 0.70, H * 0.5, world,
                   brain=brains[1] if brains else None, colour=(196, 154, 214))
    adam.heading, eve.heading = 0.0, 3.14159
    world.add_creature(adam)
    world.add_creature(eve)
    return world, [adam, eve]


def evolve(generations, ticks=2200, seed=0, verbose=True):
    """Neuroevolution: run, keep the best, mutate, repeat.

    Chosen over gradient methods because there is nothing to imitate — no
    labelled "correct" moves exist. And it is watchable: the population is two
    creatures and the selection step is one line, so a viewer can follow the
    entire algorithm without a lecture on backpropagation.
    """
    rng = np.random.default_rng(seed)
    best, best_fitness = None, None
    for gen in range(generations):
        # ELITISM: one child is an exact copy of the champion, only the other
        # is mutated.
        #
        # Without this, both children are mutated and a good brain can simply
        # be lost — which is exactly what happened on the first run: fitness
        # 3480 at generation 2, back to 465 by generation 5. Evolution was
        # discarding its best result every round and starting over.
        brains = None
        if best is not None:
            brains = [best.copy(), best.copy().mutate(rng=rng)]
        world, creatures = new_generation(seed + gen, brains)
        for _ in range(ticks):
            world.step()
            if not any(c.alive for c in creatures):
                break
        champ = max(creatures, key=lambda c: c.fitness)
        # Only replace the incumbent if this generation actually beat it.
        if best_fitness is None or champ.fitness > best_fitness:
            best, best_fitness = champ.brain.copy(), champ.fitness
        if verbose:
            print(f"  gen {gen:>3}  fitness {champ.fitness:>6}  "
                  f"age {champ.age:>5}  ate {champ.eaten:>3}  drank {champ.drunk:>3}"
                  + ("   [tree]" if champ.ate_from_tree else "")
                  + ("  *best*" if champ.fitness == best_fitness else ""))
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", type=int, default=0,
                    help="evolve N generations headless before watching")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    seed_brain = None
    if args.train:
        print(f"evolving {args.train} generations…")
        seed_brain = evolve(args.train, seed=args.seed)
        print("done — opening the garden\n")

    pygame.init()
    screen = pygame.display.set_mode((W + PANEL_W, H))
    pygame.display.set_caption("Eden — neural nets in a garden")
    clock = pygame.time.Clock()
    font = pygame.font.SysFont("Helvetica", 19, bold=True)
    small = pygame.font.SysFont("Helvetica", 13)

    gen = 0
    rng = np.random.default_rng(args.seed)
    brains = ([seed_brain.copy().mutate(rng=rng), seed_brain.copy().mutate(rng=rng)]
              if seed_brain else None)
    world, creatures = new_generation(args.seed, brains)
    focus, paused, fast = 0, False, False

    while True:
        for e in pygame.event.get():
            if e.type == pygame.QUIT:
                pygame.quit(); sys.exit()
            if e.type == pygame.KEYDOWN:
                if e.key in (pygame.K_ESCAPE, pygame.K_q):
                    pygame.quit(); sys.exit()
                elif e.key == pygame.K_SPACE:
                    paused = not paused
                elif e.key == pygame.K_TAB:
                    focus = (focus + 1) % len(creatures)
                elif e.key == pygame.K_f:
                    fast = not fast
                elif e.key in (pygame.K_n, pygame.K_r):
                    if e.key == pygame.K_n:
                        gen += 1
                        champ = max(creatures, key=lambda c: c.fitness)
                        brains = [champ.brain.copy().mutate(rng=rng),
                                  champ.brain.copy().mutate(rng=rng)]
                    else:
                        gen, brains = 0, None
                    world, creatures = new_generation(args.seed + gen, brains)

        if not paused:
            # Fast-forward runs the sim, not the frame rate — the point is to
            # skip time, and rendering every one of those frames is what makes
            # it slow in the first place.
            for _ in range(12 if fast else 1):
                world.step()

        draw_world(screen.subsurface((0, 0, W, H)), world, creatures[focus])
        draw_brain(screen, font, small, creatures[focus], world, gen, W)
        pygame.display.flip()
        clock.tick(60)


if __name__ == "__main__":
    main()
