"""Reproducible accuracy audit over a seeded, stratified sample of 100 indexed antibiotics.

Run python3 pipeline/accuracy_audit.py after a build, with the source cache present. It reads the
published files and checks them against raw inputs with separate code. accuracy_review.csv holds a
person's reading of each sampled label's maker statement, made from the label text without looking
at the parser's answer. `--context` prints the text to read when the sample changes.
"""

import argparse
import csv
import json
import math
import random
import re
import subprocess
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

if __package__:
    from . import quality
    from . import sources as src
else:
    import quality
    import sources as src

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web/public/data"
REVIEW = Path(__file__).with_name("accuracy_review.csv")
SEED = 20261225
BASELINE = "89ded41"  # The last v5 commit.
# First match wins, so the rare groups are filled before the common ones.
STRATA = (
    ("bsi_certified", 15),
    ("epa_or_indian_order", 15),
    ("repackaged", 20),
    ("multi_site", 15),
    ("unlinked", 20),
    ("other_linked", 15),
)
REPACK = {"repack_only", "source_linked"}


def read(name):
    return json.loads((OUT / f"{name}.json").read_bytes())


def stratum(d, factories):
    feis = [f["fei"] for f in d["factories"]]
    if d["best_tier"] == "bsi_certified":
        return "bsi_certified"
    if any(f["epa_violation_flag"] or factories[f["fei"]].get("regulatory_orders") for f in d["factories"]):
        return "epa_or_indian_order"
    if not feis:
        return "unlinked"
    if d["spl_status"] in REPACK:
        return "repackaged"
    return "multi_site" if len(feis) > 1 else "other_linked"


def sample(index, factories):
    groups = defaultdict(list)
    for d in sorted(index, key=lambda d: d["ndc"]):
        if d["is_antibiotic"]:
            groups[stratum(d, factories)].append(d)
    rng = random.Random(SEED)
    return [(name, d) for name, size in STRATA for d in rng.sample(groups[name], size)], {
        name: len(groups[name]) for name, _ in STRATA
    }


def wilson(hits, total, z=1.959964):
    """95% Wilson score interval, in percent."""
    if not total:
        return None
    p, scale = hits / total, 1 + z * z / total
    middle = p + z * z / (2 * total)
    spread = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))
    return max(0.0, 100 * (middle - spread) / scale), min(100.0, 100 * (middle + spread) / scale)


def rate(hits, total):
    if not total:
        return "none to check"
    low, high = wilson(hits, total)
    return f"{hits}/{total} = {100 * hits / total:.1f}% (95% CI {low:.1f} to {high:.1f}%)"


def raw_labels(detail):
    return [(src.CACHE / "spl" / f"{sid}.xml").read_text(encoding="utf-8", errors="replace") for sid in detail["set_ids"]]


# Orange Book, read without pipeline.sources or pipeline.equivalence.
def orange_book():
    with zipfile.ZipFile(src.CACHE / "orange.zip") as archive:
        header, *lines = archive.read("products.txt").decode("cp1252").splitlines()
    names = header.split("~")
    marketed, ratings = defaultdict(set), defaultdict(set)
    for line in lines:
        row = dict(zip(names, line.split("~")))
        if row["Type"] == "DISCN":
            continue
        application = {"A": "ANDA-", "N": "NDA-"}[row["Appl_Type"]] + row["Appl_No"]
        heading = "|".join([row["Ingredient"].strip(), row["DF;Route"].strip(), re.sub(r"\s*\*\*.*", "", row["Strength"]).strip()])
        for code in filter(None, row["TE_Code"].split(",")):
            marketed[f"{heading}|{code}"].add(application)
            ratings[application].add(f"{heading}|{code}")
    return marketed, ratings


def milligrams(text):
    """Leading amounts in milligrams, enough to compare "EQ 500MG BASE" with "500 mg"."""
    factors = {"GM": 1000, "G": 1000, "MG": 1, "MCG": 0.001, "UG": 0.001}
    text = text.upper().replace(",", "")
    return sorted(round(float(n) * factors[u], 6) for n, u in re.findall(r"(\d*\.?\d+)\s*(GM|G|MG|MCG|UG)\b", text))


def same_strength(orange, listed):
    """Equal amounts per container, or equal milligrams per millilitre. Bracketed repeats are ignored."""

    def per_ml(text):
        parts = re.findall(r"(\d*\.?\d+)\s*(GM|G|MG)\b[^/;+]*/\s*(\d*\.?\d*)\s*ML", text.upper().replace(",", ""))
        return sorted(round(float(n) * (1 if u == "MG" else 1000) / float(v or 1), 3) for n, u, v in parts)

    orange = orange.split("(")[0]
    return milligrams(orange) == milligrams(listed) or bool(per_ml(orange)) and per_ml(orange) == per_ml(listed)


def old_only_products(index):
    """v5 claims: grouped by FDA's free-text name, form and strength."""

    def key(d):
        if not (d["generic_name"] and d["dosage_form"] and d["strength"] and d["route"]) or d.get("orange_book_discontinued"):
            return None
        code = d["te_code"] or ""
        strength = re.sub(r"/1(?![\d.a-z])", "", re.sub(r"\s+", "", d["strength"].lower().replace(",", "")))
        return (d["generic_name"], d["dosage_form"], strength, d["route"], code) if re.fullmatch(r"AB\d*(,AB\d*)*", code) else None

    labelers = defaultdict(set)
    for d in index:
        labelers[key(d)].add(d["labeler"])
    return [
        d
        for d in index
        if key(d) and labelers[key(d)] == {d["labeler"]} and d["best_tier"] != "bsi_certified" and not d["more_documented_alternatives"]
    ]


def new_only_products(index):
    labelers = defaultdict(set)
    for d in index:
        labelers[d["ob_group_id"]].add(d["labeler"])
    return [
        d
        for d in index
        if d["ob_group_id"]
        and re.search(r"\|AB\d*$", d["ob_group_id"])
        and labelers[d["ob_group_id"]] == {d["labeler"]}
        and not d.get("orange_book_other_applications")
        and d["best_tier"] != "bsi_certified"
    ]


def contradicted(claims, marketed, ratings):
    """Claims where the Orange Book lists another marketed application in the product's own group."""
    result = []
    for d in claims:
        own = d["anda"] or d.get("nda")
        groups = [g for g in ratings[own] if milligrams(g.split("|")[2]) == milligrams(d["strength"] or "")]
        if any(marketed[g] - {own} for g in groups):
            result.append(d["ndc"])
    return result


# Establishment operations, read with regular expressions instead of the XML parser.
def raw_stages(texts, ndc):
    """Stage words that the raw label attaches to this product code, by displayName instead of code."""
    found = set()
    for text in texts:
        for act in re.findall(r"<actDefinition\b.*?</actDefinition>", text, re.DOTALL):
            if f'"{ndc}"' in act and (name := re.search(r'<code\b[^>]*displayName="([^"]*)"', act)):
                found.add(" ".join(name[1].lower().split()))
    stages = set()
    for name in found:
        if name.startswith("api manufacture"):
            stages.add("api")
        elif name in {"manufacture", "fdf manufacture"}:
            stages.add("finished_dose")
        elif name in {"repack", "relabel"}:
            stages.add("repack")
    return stages, found


def published_stages(detail):
    codes = {c for x in detail["direct_declarations"] for c in x["operation_codes"]}
    return (
        ({"api"} if "C82401" in codes else set())
        | ({"finished_dose"} if codes & {"C43360", "C101510"} else set())
        | ({"repack"} if codes & {"C73606", "C73607"} else set())
    )


WORDS = re.compile(
    r"\b(?:manuf\w*|mfd|mfg|made|dist(?:ributed|\.)|marketed|(?:re)?-?pack(?:ag)?ed|re-?label\w*|product of|by:)",
    re.IGNORECASE,
)


def context(texts):
    """Lines around any maker wording, for a person to read. Uses no parser rules."""
    for text in texts:
        plain = re.sub(r"<(?:/?paragraph|br|/?item|/?t[dhr]|/?title|/?text|/?section)\b[^>]*>", "\n", text)
        plain = re.sub(r"<[^>]+>", "", plain).replace("&#xA0;", " ").replace("&amp;", "&")
        rows = [" ".join(r.split()) for r in plain.split("\n") if r.strip()]
        shown, last = [], -1
        for i, row in enumerate(rows):
            if WORDS.search(row) and (len(row) < 160 or re.search(r"(?:manufactured|distributed|made|mfd\.?|marketed) (?:by|for|in):? [A-Z]", row)):
                for j in range(max(i, last + 1), min(i + 6, len(rows))):
                    shown.append(rows[j][-300:])
                    last = j
        yield shown


def score_prose(chosen, labels, review):
    """Compare the parser with the reader. A wrong company or role is a false positive and a miss."""
    tp = fp = fn = tn = 0
    countries = [0, 0]
    errors = []
    for _, d in chosen:
        truth = review[d["ndc"]]
        found = (labels.get(d["ndc"]) or {}).get("label_prose_maker")
        expected = truth["role"] or None
        correct = bool(found and expected and found["role"] == expected and truth["maker"].casefold() in found["text"].casefold())
        tp += correct
        fp += bool(found and not correct)
        fn += bool(expected and not correct)
        tn += not found and not expected
        if correct:
            countries[1] += 1
            countries[0] += (found["country_mentioned"] or "") == truth["country"]
        if found and not correct or expected and not correct or correct and (found["country_mentioned"] or "") != truth["country"]:
            errors.append((d["ndc"], expected, truth["maker"], truth["country"], found))
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "countries": countries, "errors": errors}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", action="store_true", help="Print each sampled label's maker wording for review")
    args = parser.parse_args(argv)
    index, factories, labels = read("search_index"), read("factories"), read("spl_evidence")
    chosen, sizes = sample(index, factories)
    if args.context:
        for name, d in chosen:
            print(f"## {d['ndc']} | {d['labeler']} | {d['generic_name']} | {name}")
            if d["ndc"] in labels:
                for rows in context(raw_labels(labels[d["ndc"]])):
                    print("\n".join("   " + r for r in rows) or "   (no maker wording)")
            else:
                print("   (no label)")
        return 0

    print("Sample", {name: f"{size} of {sizes[name]:,}" for name, size in STRATA}, "seed", SEED)
    rows = [d for _, d in chosen]
    print("\n1. Site links, ProPublica history against the current label")
    for title, items in (("sample", rows), ("all antibiotics", index)):
        result = quality.site_agreement(items, labels)
        print(f"  {title}: at least one shared site {rate(result['agreed'], result['checked'])}")
        print(f"    every historical site on the label {rate(result['every_historical_site_declared'], result['checked'])}")
        print(f"    by historical method {result['by_method']}, by label {result['by_label']}")
        print(f"    disagreements {result['disagreements']}")

    print("\n2. Orange Book groups against raw products.txt")
    marketed, ratings = orange_book()
    grouped = [d for d in rows if d["ob_group_id"]]
    right = [d for d in grouped if d["ob_group_id"] in ratings[d["anda"] or d.get("nda")]
             and same_strength(d["ob_group_id"].split("|")[2], d["strength"])]
    print("  sample group is a rating of the product's own application and strength", rate(len(right), len(grouped)))
    every = [d for d in index if d["ob_group_id"]]
    right = [d for d in every if d["ob_group_id"] in ratings[d["anda"] or d.get("nda")]]
    print("  whole index", rate(len(right), len(every)))
    claims = new_only_products(index)
    print("  only-product claims now", len(claims), "contradicted", len(contradicted(claims, marketed, ratings)))
    try:
        old = json.loads(
            subprocess.check_output(["git", "show", f"{BASELINE}:web/public/data/search_index.json"], cwd=ROOT, stderr=subprocess.DEVNULL)
        )
    except (OSError, subprocess.CalledProcessError):
        print("  baseline commit unavailable")
    else:
        claims = old_only_products(old)
        false = contradicted(claims, marketed, ratings)
        held = {d["ndc"]: d for d in index}
        groups = defaultdict(set)
        for d in old:
            groups[held[d["ndc"]]["ob_group_id"]].add(d["labeler"])
        inside = sum(bool(held[d["ndc"]]["ob_group_id"]) and len(groups[held[d["ndc"]]["ob_group_id"]]) > 1 for d in claims)
        print(f"  only-product claims at {BASELINE}: {len(claims)}, contradicted by the Orange Book {len(false)}, "
              f"of which another labeler was already in our index {inside}")
        ordered = {fei for fei, f in factories.items() if f.get("regulatory_orders")}
        links = {d["ndc"]: {f["fei"] for f in d["factories"]} for d in old}
        steered = [d for d in old if any(links[n] & ordered for n in d["more_documented_alternatives"])]
        now = [d for d in index if any({f["fei"] for f in held[n]["factories"]} & ordered for n in d["more_documented_alternatives"])]
        print(f"  products offered an option from a site with an Indian order: {len(steered)} "
              f"({sum(d['is_antibiotic'] for d in steered)} antibiotics) then, {len(now)} now")

    print("\n3. Maker statement in label text, against a person's reading")
    with REVIEW.open(encoding="utf-8", newline="") as file:
        review = {r["ndc"]: r for r in csv.DictReader(file)}
    if missing := {d["ndc"] for d in rows} - review.keys():
        print("  Review these labels first with --context:", sorted(missing))
        return 1
    result = score_prose(chosen, labels, review)
    tp, fp, fn = result["tp"], result["fp"], result["fn"]
    print("  precision", rate(tp, tp + fp))
    print("  recall", rate(tp, tp + fn))
    print("  correctly silent", result["tn"], "| country right", rate(*result["countries"]))
    for error in result["errors"]:
        print("   ", error)

    print("\n4. Stage on the product's own label, against raw displayName text")
    confusion, wrong, counted = Counter(), [], 0
    for _, d in chosen:
        if d["ndc"] not in labels:
            continue
        counted += 1
        mine = published_stages(labels[d["ndc"]])
        raw, _ = raw_stages(raw_labels(labels[d["ndc"]]), d["ndc"])
        for stage in ("api", "finished_dose", "repack"):
            confusion[stage, stage in raw, stage in mine] += 1
        if raw != mine:
            wrong.append((d["ndc"], sorted(raw), sorted(mine)))
    print("  all three stages right", rate(counted - len(wrong), counted), wrong)
    for stage in ("api", "finished_dose", "repack"):
        tp, fp, fn = confusion[stage, True, True], confusion[stage, False, True], confusion[stage, True, False]
        print(f"  {stage}: precision {rate(tp, tp + fp)}, recall {rate(tp, tp + fn)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
