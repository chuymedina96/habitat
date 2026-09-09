#!/usr/bin/env bash
# Eden — both servers. The key stays server-side; see server/mind.py.
set -e
cd "$(dirname "$0")"
export GEMINI_API_KEY="${GEMINI_API_KEY:?set GEMINI_API_KEY first}"
.venv/bin/python server/mind.py &
MIND=$!
cd web && python3 -m http.server 8420 --bind 127.0.0.1 &
WEB=$!
trap "kill $MIND $WEB 2>/dev/null" EXIT
echo "  garden : http://127.0.0.1:8420"
echo "  mind   : http://127.0.0.1:8421"
wait
