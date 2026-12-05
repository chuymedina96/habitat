#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # absolute, captured before any cd
# Load-time smoke test.
#
# There is no browser available here, so habitat.js is evaluated under a permissive
# three.js stub and browser-global shims. It renders nothing — it exists to catch
# the class of bug that blanks the page and leaves no trace in any static check:
# temporal dead zones, undefined references, wrong declaration order.
#
# It has already earned its keep once: N_SENSES referenced N_CONCEPTS five lines
# before that const was declared, which threw on load and showed as an empty
# page with the server happily returning 200 for every file.
set -e
cd "$(dirname "$0")/stub"
cp ../../web/*.js .        # everything, so a new module is never missed
python3 - <<'PY'
p = "habitat.js"; s = open(p).read()
s = s.replace('import * as THREE from "three";',
              'import THREEDEFAULT from "./three.js";\nconst THREE = THREEDEFAULT;')
open(p, "w").write(s)
PY
node shim.mjs

# Mechanics, not syntax. A module that loads perfectly into a world where
# nothing can eat or drink is still broken.
node ../alive_test.mjs

# Perception. A world it cannot see is a world it cannot learn.
node ../vision_test.mjs

# ── every HUD panel must still be written to ────────────────────────────────
# A splice from one panel to another once swallowed four of them silently. The
# module still evaluated, the game still ran, and the panels were simply blank
# forever. Cheap to pin, invisible otherwise.
node "$HERE/panels_test.mjs" || exit 1

# ── the two measurement claims ──────────────────────────────────────────────
# "It learned that follow_other does not work" and "listening to you has cost
# it" are either facts about counted outcomes or sentences written in a prompt
# and then believed. This is what keeps them the first kind — and in particular
# that the voice's record can come out BOTH ways, which is the only thing that
# makes it an experiment rather than decoration.
node "$HERE/outcome_test.mjs" || exit 1

# ── who answers when you speak ──────────────────────────────────────────────
# The reflex voice said "a sound I cannot decode" while the planner, which had
# understood, quietly did what was asked. The reply you hear must come from the
# mind that decides — and a routine re-plan must NOT speak as a reply.
node "$HERE/voice_reply_test.mjs" || exit 1

# ── tilt steering ───────────────────────────────────────────────────────────
# Trigonometry against a sensor no laptop has. Every way of getting it wrong
# produces a phone that steers badly rather than a page that looks broken, so it
# is invisible here and obvious in someone's hand.
node "$HERE/touch_test.mjs" || exit 1

# ── which model ends up doing the thinking ──────────────────────────────────
# A runtime heuristic picks the planner, so when it is wrong the simulation gets
# quietly dumber and nothing on screen says why. The first version scored "mini"
# as a bonus and ranked gpt-5-mini above gpt-6-astra — the exact inversion of its
# purpose, and invisible without this.
python3 "$HERE/model_pick_test.py" || exit 1

# ── is evolution selecting anything at all? ─────────────────────────────────
# It was not, for weeks, and the generation counter rose the whole time — which
# is exactly why nobody noticed. A frozen selection loop looks identical to a
# working one from the outside.
node "$HERE/evolution_test.mjs" || exit 1

# ── does the record tell the truth about learning? ──────────────────────────
# This is the one place most able to manufacture a result: "learning began at
# generation 11" is believed, printed and repeated, and wrong arithmetic looks
# exactly as confident as right arithmetic. learningOnset was wrong twice before
# this file existed, both times producing plausible numbers. The negative cases
# matter most — a statistic that cannot say "nothing happened" cannot be trusted
# when it says something did.
node "$HERE/record_test.mjs" || exit 1

# ── can it remember, and does remembering break it? ─────────────────────────
# A recurrent loop is the easiest thing in a small network to get subtly and
# invisibly wrong. The saturation cases matter more than the capability ones: a
# loop that drives itself pins every unit and then reports the same thing forever
# regardless of the world, which reads as a broken simulation and is strictly
# worse than having no memory at all.
node "$HERE/memory_test.mjs" || exit 1

# ── does the store keep what it was given, comparably? ──────────────────────
# The point of the database is COMPARISON, not storage. The client resends its
# tail on every sync, so a duplicate row is the normal failure rather than an
# edge case — and duplicates would corrupt every average computed later, silently.
python3 "$HERE/store_test.py" || exit 1

# ── the dashboard's arithmetic, and the rule it must not break ──────────────
# Colour follows the ENTITY, never its row. The obvious implementation — colour by
# array index after filtering — repaints the survivors when one series is removed,
# silently, only with more than one on screen, and a screenshot of any single state
# looks correct either way.
node "$HERE/dash_test.mjs" || exit 1

# ── inheritance, and the operator that is plausibly wrong ───────────────────
# Per-weight crossover is the obvious implementation and close to noise for a
# network: two brains that work have no reason to use hidden unit 7 for the same
# thing, so mixing weight 4 of unit 7 from one parent with weight 5 from the other
# combines halves of unrelated features. Nothing about the child LOOKS broken — it
# just never inherits anything.
node "$HERE/lineage_test.mjs" || exit 1
