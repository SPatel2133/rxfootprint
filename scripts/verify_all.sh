#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

echo "Running pipeline and WHO/AMRIA rule tests"
python3 -m unittest discover -s tests -v

if command -v ruff >/dev/null 2>&1; then
  ruff check pipeline tests
else
  echo "Skipping lint because Ruff is not installed." >&2
fi

cd web
if [[ ! -d node_modules ]]; then
  npm ci
fi
npm test
npm run typecheck
npm run build
