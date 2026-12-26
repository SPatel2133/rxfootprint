"""Fail a refresh that loses DailyMed label coverage against the committed dataset."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

META = "web/public/data/meta.json"
KEYS = ("ndcs_covered", "antibiotic_ndcs_covered")


def regressions(before, after, max_drop=5):
    """Coverage counts that fell by more than max_drop percent of their previous value."""
    result = []
    for key in KEYS:
        old, new = before.get("spl_coverage", {}).get(key), after.get("spl_coverage", {}).get(key)
        if not old:
            continue  # Older datasets may not record this count.
        drop = 100 * (old - (new or 0)) / old
        if drop > max_drop:
            result.append(f"{key} fell {drop:.1f}% ({old:,} to {new or 0:,}), limit {max_drop}%")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-drop", type=float, default=5, help="Largest allowed drop, in percent")
    parser.add_argument("--base", default="HEAD", help="Git revision holding the previous dataset")
    args = parser.parse_args(argv)
    root = Path(__file__).resolve().parents[1]
    before = json.loads(subprocess.check_output(["git", "show", f"{args.base}:{META}"], cwd=root))
    after = json.loads((root / META).read_bytes())
    failures = regressions(before, after, args.max_drop)
    for key in KEYS:
        print(key, before.get("spl_coverage", {}).get(key), "->", after["spl_coverage"].get(key))
    for failure in failures:
        # GitHub shows ::error:: lines on the run summary.
        print(f"::error::Label coverage regression: {failure}. Rerun to resume from the saved label cache.")
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
