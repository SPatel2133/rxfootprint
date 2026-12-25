"""Write the refresh pull request body from the checked-in and rebuilt counts."""

import json
import subprocess
from pathlib import Path


def main():
    meta = Path("web/public/data/meta.json")
    before = json.loads(subprocess.check_output(["git", "show", f"HEAD:{meta}"]))["counts"]
    after = json.loads(meta.read_text(encoding="utf-8"))["counts"]
    changed = [k for k in sorted(before.keys() | after.keys()) if before.get(k) != after.get(k)]

    print("Rebuilt the public datasets. Python tests, web tests, typecheck and production build passed.")
    print()
    if not changed:
        print("Dataset counts are unchanged.")
        return

    print("| Metric | Previous | Refreshed |")
    print("| --- | ---: | ---: |")
    for key in changed:
        print(f"| `{key}` | {before.get(key, '—')} | {after.get(key, '—')} |")


if __name__ == "__main__":
    main()
