#!/usr/bin/env bash
# Habitat — one server. The API key stays server-side; see server/mind.py.
#
#   ./run.sh                          Gemini (default, free tier)
#   MIND_BASE_URL=https://api.openai.com/v1 MIND_API_KEY=sk-... ./run.sh
#   MIND_BASE_URL=http://localhost:11434/v1 MIND_MODEL=llama3 ./run.sh
#
# Any OpenAI-compatible endpoint works — that is the whole protocol this speaks.
#
# This used to start two servers on two ports. It starts one, on one port, which
# is exactly what runs in production — so "works locally, breaks deployed" has
# one fewer place to hide.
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
exec $PY server/mind.py
