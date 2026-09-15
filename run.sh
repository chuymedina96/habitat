#!/usr/bin/env bash
# Eden — both servers. The API key stays server-side; see server/mind.py.
#
#   ./run.sh                          Gemini (default, free)
#   MIND_BASE_URL=https://api.openai.com/v1 MIND_API_KEY=sk-... ./run.sh
#   MIND_BASE_URL=http://localhost:11434/v1 MIND_MODEL=llama3 ./run.sh
#
# Any OpenAI-compatible endpoint works — that is the whole protocol this speaks.
set -e
cd "$(dirname "$0")"

if [ -z "$MIND_API_KEY" ] && [ -z "$OPENAI_API_KEY" ] && [ -z "$GEMINI_API_KEY" ]; then
  echo "No key set. Use one of:" >&2
  echo "  GEMINI_API_KEY=...  ./run.sh" >&2
  echo "  MIND_API_KEY=sk-... MIND_BASE_URL=https://api.openai.com/v1 ./run.sh" >&2
  echo "(or MIND_BASE_URL=http://localhost:11434/v1 for a local model, no key)" >&2
  exit 1
fi

PY=python3
[ -x .venv/bin/python ] && PY=.venv/bin/python

$PY server/mind.py &
MIND=$!
python3 serve.py &        # no-cache, serves web/
WEB=$!
trap "kill $MIND $WEB 2>/dev/null" EXIT
echo "  garden : http://127.0.0.1:8420"
echo "  mind   : http://127.0.0.1:8421"
wait
