#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # absolute, captured before any cd
# Load-time smoke test.
#
# There is no browser available here, so eden.js is evaluated under a permissive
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
p = "eden.js"; s = open(p).read()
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
