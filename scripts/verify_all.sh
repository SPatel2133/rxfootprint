#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# One command per line: "set -e" ignores a failure in all but the last command of "a && b && c".
seeds=(42 1337 99999)

echo "Running pipeline and WHO/AMRIA rule tests"
python3 -m unittest discover -s tests -p "test_*.py" -v

if command -v ruff >/dev/null 2>&1; then
  ruff check pipeline tests
else
  echo "Skipping lint because Ruff is not installed." >&2
fi

echo "Fuzzing the pipeline"
for seed in "${seeds[@]}"; do
  python3 tests/fuzz_rxfootprint.py "$seed"
done

# The web fuzzer loads jiti from web/node_modules.
if [[ ! -d web/node_modules ]]; then
  npm --prefix web ci
fi

echo "Fuzzing the web library"
for seed in "${seeds[@]}"; do
  node web/tests/fuzz_web.mjs "$seed"
done

echo "Testing and building the web app"
cd web
npm test
npm run typecheck
npm run build
# Skips, with a message, when Chrome is not installed.
npm run test:journey

echo "All checks passed."
