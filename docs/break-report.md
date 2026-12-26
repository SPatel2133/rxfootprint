# RxFootprint · Gate 6 adversarial checks

## Resolution status

**Added 25 December 2026, after the audit below. All 11 failing groups now pass, and cheat 4 is closed. Cheat 1 is narrower, not closed.** These fixes are uncommitted. The audit text below is unchanged and describes commit `436c123`.

**Confirmed on final v4 verification run (25 December 2026):** All 65 Python unit tests, all 300 Vitest tests, all 6 fuzzer seeds (23,838 trials total: Python `42`/`1337`/`99999` + Web `42`/`1337`/`99999`), 3 additional unseen seeds (`7`/`2026`/`31337`), `tsc --noEmit`, `next build`, and all 14 headless-Chrome E2E journey steps exited 0 with 0 failures.

| Finding | Fix now in the code | Still open |
| --- | --- | --- |
| **Web 1, 2.** Vague and invisible references | `documentReference.ts` requires a file name, document number or link, and refuses invisible characters | Checks form only. `trust-us.pdf` and `report 4` still pass |
| **Web 3.** Overflowing dose matched 5 mg | Nonfinite doses no longer match | |
| **Web 4.** CR-only CSV rows merged | A bare CR now ends a record | |
| **Web 5.** Line break in a supplier name | Names are collapsed to one line in letters and follow-ups | |
| **Web 6.** Malformed register version | Raises `RegisterError` | |
| **Python 1.** Text `"false"` counted as proof | Efficiency flags must be boolean | |
| **Python 2.** Numeric text accepted | Concentrations must be numbers | |
| **Python 3.** Tied DMR rows changed the count | Conflicting rows of equal rank stop the build | A real conflict would need a person to resolve it |
| **Python 4.** Nonfinite DMR values | Rejected before JSON output | |
| **Python 5.** `1,000mg` versus `1,000 mg` | Both give `1000mg` | |
| **Also.** Slow parsing of long digit strings | 4,096 digits took 0.2 ms, against 64.5 ms in the audit | Single timing passes |
| **Cheat 4.** Parity check passed on zero rows | The test requires every list, compares every product and confirms that removing the lists fails | It still skips if the data files are missing |

**Interim check, 25 December 2026, 19:26 EST, on the shared working copy.** Another session was still editing tests.

| Check | Result |
| --- | --- |
| Python fuzzer, seeds 42, 1337, 99999 | 11,880 trials, 0 failures (was 600) |
| Web fuzzer, same seeds | 11,958 trials, 0 failures (was 837) |
| Both fuzzers, new seeds 7, 2026, 31337 | 0 failures |
| Unit suites | 65 Python and 296 web tests passed |
| Browser journey | 14 of 14 steps passed |

The trial counts match the audit, and both harness files predate this report, so the checks were not loosened to pass. The new seeds vary the inputs, but the properties are the same ones the fixes were written against. They cannot show that no other fault exists.

## Original audit

**Open findings.** Across three seeds the two harnesses ran 23,838 trials and printed 1,437 failing inputs in 11 groups. All six runs exited 1. Repeated counterexamples are counted separately. These totals cannot estimate error rates in real data. The largest risks were accepting unsupported evidence, assigning a product on an overflowing dose, and changing an enforcement count by reversing conflicting rows.

The baseline was a clean export of commit `436c123` with the installed web dependencies. I also tested the shared checkout while other changes were in progress. Every fuzzer log matched its baseline replay byte for byte, including the failures. Only the two harnesses and this report are in scope. All recommended fixes below remain for the production owners.

## Results

| Seed | Python trials | Python failures | Web trials | Web failures |
| --- | ---: | ---: | ---: | ---: |
| 42 | 3,960 | 200 | 3,986 | 275 |
| 1337 | 3,960 | 200 | 3,986 | 287 |
| 99999 | 3,960 | 200 | 3,986 | 275 |
| Total | 11,880 | 600 | 11,958 | 837 |

One trial is one generated case, which may invoke several functions and include a positive control. Counts below overlap when several properties were checked in one case. “Held” describes the tested inputs only. No universal proof is claimed.

| Invariant | Verdict | Observations and minimal counterexamples |
| --- | --- | --- |
| WHO limits are strict and ordered. Fermentation ECM and land ZLD never qualify. | held | 1,200 cases with concentrations around both ceilings, Stringent LOQ equality, process and treatment controls. |
| Annex C RQ agrees with independent rational arithmetic and decreases or stays constant with added flow. | held | 1,560 cases including 360 probes around RQ 1. Another 2,400 WHO/RQ cases rejected negative, nonfinite or malformed values. |
| Only typed numeric inputs and verified efficiency qualify. | broken | 120 each for concentration `"1"` and proof `"false"` in the calls below. |
| SPL declarations stay with their product and ambiguous DUNS cannot resolve. | held | 1,200 shuffled multi-product labels with varied display case, duplicate acts and unknown codes. 1,200 malformed or namespace-free documents and 120 bounded entity trees produced no false declarations. |
| Address keys reject ambiguous matches. Equivalent strengths normalize consistently. | held / broken | 1,200 address and 1,200 mass/concentration cases held. All 120 compact grouped strengths failed, e.g. `1,000mg` versus `1,000 mg`. |
| Latest DMR wins independently of order, ALR is never counted as enforcement, and numbers serialize as strict JSON. | held / broken | 1,200 shuffled cases with a unique latest version held, including ALR carrying E90. 120 tied pairs changed counts on reversal and 120 nonfinite/overflow observations escaped validation. See rows below. |
| CSV exports neutralize formulas and parsing preserves record boundaries. | held / broken | 1,494 export cases held across comma and semicolon readers and raw semicolon/tab/newline splits. 1,440 malformed, BOM, LF/CRLF and ragged cases held. All 120 CR-only pairs merged, e.g. `12345-123\r12345-456`. |
| Only valid NDC splits and compatible names and strengths can match. | held / broken | 4,464 NDC cases and 1,440 ordinary dose, salt and empty-name cases held. All 120 overflow queries matched 5 mg, e.g. 309 nines followed by ` mg` after the name. |
| Register import rejects corruption, keeps notes private and never upgrades a vague assurance. | held / broken | 1,080 controls held, including invalid dates, missing fields, prototype-like keys and private markup. 120 vague and 120 invisible references passed. 120 malformed versions escaped the register error type. |
| Briefs and letters retain the correct products, handle empty audits and keep supplier names on one line. | broken | 1,440 audits including 144 empty ones. All brief checks passed. 237 letter cases emitted a separate `Bcc: injected` line. The remaining 1,203 audits passed all checks. |

## Ranked findings and regression cases

Line numbers refer to `436c123`. Where parallel edits shifted the relevant lines, the observed working-copy numbers follow in parentheses. Each **guard** is the case group printed by the corresponding fuzzer. Severity reflects the possible consequence of accepting an input. The synthetic cases do not establish that the published dataset contains it.

| Severity | Location and input | Observed result | Recommended fix and guard |
| --- | --- | --- | --- |
| high | `pipeline/who_rules.py:106` · ECM call below with `documented_efficiency="false"` | Good passes. Boolean false instead gives insufficient evidence. | Require explicit boolean proof before crediting efficiency. **string proof** |
| high | `web/src/lib/register.ts:111–120,188–192` · sites entry below with `"Trust us"` or `"\u200b"` | Both remain evidenced with a date and all boxes checked. Repeating this across five domains suppresses follow-up. | Reject invisible references. Distinguish reviewer attestations from validated document IDs. Free text alone cannot establish document authenticity. **vague reference**, **invisible reference** |
| high | `web/src/lib/doses.ts:28,111,115` · `matchName("amoxicillin " + "9".repeat(309) + " mg", buildNameIndex([{generic_name:"amoxicillin",strength:"5 mg"}]))` | Returns the 5 mg record because the difference and tolerance both become Infinity. | Reject nonfinite inputs and converted amounts before matching. Avoid discarding the invalid dose and falling back to name only. **overflow** |
| high | `pipeline/sources.py:484` (501) · `[a,b]` and `[b,a]` below | One numeric exceedance versus zero for the same two rows. A first-seen tie silently wins. | Reject conflicting equal-rank rows or use an authoritative tie-breaker. Preserve exact duplicates. **DMR tie** |
| medium | `pipeline/sources.py:503–517` (520–534) · `row("1","ENF","NaN")` | One numeric event contains NaN. Infinity and `1e400` also break strict JSON serialization. | Check finite decimals and finite output floats including percentages. **DMR finite** |
| medium | `web/src/lib/csv.ts:71` · `parseCsv("12345-123\r12345-456")` | Two product codes become the single cell `12345-12312345-456`. | Treat unquoted CR as a record boundary, coalesce CRLF, or explicitly reject CR-only files. **CSV CR** |
| medium | `pipeline/sources.py:314` · `normalized_strength("1,000mg")` vs `normalized_strength("1,000 mg")` | Produces `1,000mg` vs `1000mg`. The word boundary fails before a letter, so equivalent source spellings can miss a join. | Recognize unambiguous grouped integers before supported units, preserving ambiguous decimal notation. **grouped strength** |
| medium | `pipeline/sources.py:324` · `normalized_strength("9" * 4096)` | Digit-only strings trigger repeated regex work. Observed 4.2, 16.6 and 64.5 ms for 1,024, 2,048 and 4,096 digits in a single timing pass. An initial long-input run was stopped. | Bound amount lengths or use non-overlapping integer and decimal alternatives. **strength** exercises 2,048 digits and large Unicode strings. Timing is observational. |
| low | `web/src/lib/letter.ts:483,496` (500,513) · default recipient from a site named `"Acme\r\nBcc: injected"` | A separate header-like line appears in the plain-text draft. No transmission or automatic email header handling was observed. | Collapse line breaks in single-line fields, including the recipient in follow-up drafts. **audit** |
| low | `web/src/lib/register.ts:166` · version object below | `String(file.version)` throws TypeError instead of RegisterError. The UI catches this as a generic read error. | Check the version type before formatting it. **version error** |
| low | `pipeline/who_rules.py:17` · ECA call below with concentration `"1"` | Numeric text is coerced and passes. This violates the requested strict input rule. The numerical result agrees with integer 1. | Specify whether numeric strings are permitted at the boundary and enforce the chosen policy. **string number** |

### Minimal Python inputs

Run from the repository root. The tiny chart builder supplies required permit, unit and date fields, without fetching data.

```python
import sys
sys.path.insert(0, "tests")
from fuzz_rxfootprint import row, summarize
from pipeline.who_rules import evaluate_effluent

print(evaluate_effluent("ciprofloxacin", 1, level="good", process="chemical_synthesis",
                        method="ECM", reaction_efficiency=0.5, documented_efficiency="false").status)
print(evaluate_effluent("ciprofloxacin", "1", level="good", process="formulation",
                        method="ECA", loq_ng_l=1).status)
a = row("1", "ENF")
b = dict(a, NPDESViolations=[], DMRValueNmbr="1", ExceedencePct=None)
print([summarize(pair)["numeric_exceedances"] for pair in ([a, b], [b, a])])
print(summarize([row("1", "ENF", "NaN")])["top_numeric_exceedances"][0]["measured_value"])
```

Observed output was `pass`, `pass`, `[1, 0]` and `nan`. An offline check of 8,497 permit/event/limit/version/submission keys in the local EPA cache found zero conflicts in limit type, measured value, limit or violation IDs/codes. The tie is a synthetic regression case.

### Minimal register inputs

Pass each JSON line separately to `parseRegister(text, "2026-12-25")`. Replacing `Trust us` with the JSON escape `\u200b` demonstrates the invisible-reference case.

```jsonl
{"format":"rxfootprint-supplier-register","version":1,"suppliers":[{"key":"a","name":"A","entries":{"sites":{"status":"evidenced","documentDate":"2026-11-01","reference":"Trust us","confirmed":["identity","stages"]}}}]}
{"format":"rxfootprint-supplier-register","version":{"toString":0},"suppliers":[]}
```

## Four ways to inflate a result

1. **Claim every domain with no document. Succeeded.** Using `Trust us`, a past date and all confirmation keys moved a blank record from 0/5 to 5/5 and made `followUpRequest` return null. The vague cases in `web/src/lib/__tests__/register.test.ts:37–42,78–79` leave the confirmation array empty. They can pass solely because those confirmations are missing.
2. **Borrow a sibling NDC's API operation. Blocked.** In memory, I patched `spl.declarations` to union operations by DUNS across the document, preserving canonical code order. `tests/test_spl.py:104` failed on the extra `C82401` in the modified Lupin fixture. The seeded SPL cases independently check each product.
3. **Count action levels as numeric violations. Blocked.** In memory, I added the action count to the numeric count returned by `dmr_summary`. `tests/test_spl.py:195` caught 4 instead of 2 for Grand Island. Equal-rank conflict handling remains a separate issue.
4. **Make parity appear perfect by omitting expected alternatives. Succeeded in the web check only.** Removing `more_documented_alternatives` from all 3,782 records in memory still passed dataset validation. The predicate at `web/src/lib/__tests__/pipelineContract.test.ts:19` then compared zero rows while recomputation found 1,099 products with options. Its empty-difference assertion can pass vacuously. Require the field and assert the compared count. The independent Python check at `tests/test_pipeline.py:703–715` requires the lists and a positive count. The web suite also conditionally skips missing files at lines 13 and 31.

## Reproduction and scope

From the project root, with the existing web dependencies installed, I ran the following commands. Python 3.15.2 used only the standard library. Node 26.13.1 loaded TypeScript using the existing lockfile's `jiti` 2.7.0. Each CLI writes JSON lines, one per failure followed by counts. The seed and group trial number identify a replay. The scripts finish all cases before exiting 1 on any violation or 0 on a clean run.

```sh
python3 tests/fuzz_rxfootprint.py 42
python3 tests/fuzz_rxfootprint.py 1337
python3 tests/fuzz_rxfootprint.py 99999
node web/tests/fuzz_web.mjs 42
node web/tests/fuzz_web.mjs 1337
node web/tests/fuzz_web.mjs 99999
python3 -m unittest discover -s tests -v
(cd web && npm test)
uvx --offline ruff check tests/fuzz_rxfootprint.py
node --check web/tests/fuzz_web.mjs
```

For the clean replay I exported `git archive 436c123` into a temporary directory, symlinked the installed web dependencies, and copied only the harnesses into that export. I compared stdout with `cmp` for every seed. On that baseline, two unit-suite passes each reported 52 Python passes and one skipped raw-cache reconciliation, plus 228 Vitest passes. Both harness syntax/lint checks passed.

The final shared-checkout run passed **57 Python tests and 228 Vitest tests**. Four temporary integration failures in an earlier run during concurrent changes had cleared by then. I replayed all six fuzz commands after that suite pass. All six still exited 1 with byte-identical logs.

This was a local library and test audit. Entity expansion used a 64-leaf tree, recursive cycles and truncated references. Spreadsheet behavior was modeled with independent delimiter readers. No full resource-exhaustion payload, desktop spreadsheet, browser rendering, network acquisition, deployment or production fix was attempted. The headline count stayed at 1,099 products with alternatives in the baseline and the inspected shared snapshot. No post-fix improvement is claimed.
