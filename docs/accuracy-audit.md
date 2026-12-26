# Accuracy audit

This audit checks the published v6 dataset against raw inputs. It uses separate code from the build, and one person's reading of 100 labels. It covers how well the data repeats its sources. It says nothing about how much antibiotic any site discharges.

Rerun it after a build, with the source cache present:

```sh
python3 pipeline/accuracy_audit.py            # every figure below
python3 pipeline/accuracy_audit.py --context  # the label text to read when the sample changes
```

## Sample

100 antibiotic product codes, drawn with seed `20261225`. A product goes into the first group it fits. The rare groups are oversampled on purpose, so the sample rates are not estimates for the whole index. Whole-index figures are given where the check could run on everything.

| Group | Sampled | In index |
| --- | ---: | ---: |
| BSI-certified site | 15 | 80 |
| EPA flag or Indian order | 15 | 205 |
| Repackaged or relabeled | 20 | 1,197 |
| Several linked sites | 15 | 215 |
| FDA-listed, no linked site | 20 | 1,168 |
| Other linked | 15 | 1,606 |

Intervals are 95% Wilson score intervals.

## Results

| Check | Result | 95% interval |
| --- | ---: | ---: |
| 1. Site links: at least one site in common, sample | 48/48 = 100% | 92.6 to 100% |
| 1. Site links: at least one site in common, all dual-source antibiotics | 2,067/2,085 = 99.1% | 98.6 to 99.5% |
| 1. Site links: every historical site is on the label, all | 2,055/2,085 = 98.6% | 98.0 to 99.0% |
| 2. Orange Book group belongs to the product's own application and strength, sample | 66/66 = 100% | 94.5 to 100% |
| 2. Orange Book group belongs to the product's own application, all | 3,570/3,570 = 100% | 99.9 to 100% |
| 3. Maker statement, precision, first pass | 79/81 = 97.5% | 91.4 to 99.3% |
| 3. Maker statement, recall, first pass | 79/81 = 97.5% | 91.4 to 99.3% |
| 3. Maker statement, precision and recall, after one fix | 80/81 = 98.8% | 93.3 to 99.8% |
| 3. Country beside a correct maker statement | 75/80 = 93.8% | 86.2 to 97.3% |
| 4. Stage: API, finished dose and repack all right | 100/100 = 100% | 96.3 to 100% |

### 1. Site links

The check compares ProPublica's historical product-to-site links with the making sites on the current DailyMed label. A repackager's label counts through its verified source label. 2,085 antibiotics have both.

**The two sources are not independent.** For 2,063 of the 2,085, ProPublica itself matched the site from a label's DUNS number. Agreement there mostly shows that labels have changed little and that both joins work. Only 22 rest on an address match, and 20 of those agree. That group is too small for a tight estimate. Of the 2,085, 1,175 use the product's own label, where 1,157 agree. The other 910 use the source label, and all agree.

18 antibiotics name no site in common. In the cases read, the label had moved to another maker or listed a different registration for the same company. `0781-5438` links to Sandoz GmbH in history, while its label declares Qilu for API manufacture. Acella's sulfacetamide products now declare Alliant. We keep both links and mark which source each came from.

The audit also found a defect. Four site IDs in ProPublica's file have leading zeros, so Ingenus appeared as two sites (`0002246963` and `2246963`). Both IDs now resolve to one record.

### 2. Orange Book equivalence

A separate reader parses `products.txt` and shares no code with the build.

| "Only product" claims | v5 | v6 |
| --- | ---: | ---: |
| Claims made | 74 | 0 |
| Contradicted by another marketed application in the raw Orange Book | 74 | 0 |
| Of those, another labeler was already in our own index | 69 | 0 |

v5 grouped products by FDA's free-text name and dosage form. "TABLET" and "TABLET, FILM COATED" fell into separate groups, and so did misspellings such as "ciprofolxacin". v6 groups by the Orange Book heading and code.

An AB rating normally needs a second application, so a true sole source rarely has one. Two products (`65862-751` and `65862-698`) still have no other labeler in our index. The Orange Book lists three and two other applications for them, and `orange_book_other_applications` records that. They must not be described as the only product.

Grouping needs an exact application and strength match. Products whose NDC strength is written differently, such as "10 mg/g" for "1%", get no group and no options. 2,897 of 4,471 antibiotics have a group.

### 3. Maker statements in label text

`label_prose_maker` holds the label's own words, such as "Manufactured by: Lupin Limited, Goa 403722, India". It is never matched to a factory and never earns certification credit.

One reader recorded the role, company and country for all 100 labels from the label text, before seeing the parser's answers for them. The readings are in [`accuracy_review.csv`](../pipeline/accuracy_review.csv). "Manufactured by" outranks "Manufactured for", which outranks "Distributed by". A repackager's own statement does not count. A label naming two unrelated makers should give no answer. A wrong role or company counts against both precision and recall.

81 labels name a maker and 19 do not. The parser stayed silent on all 19. The first pass made two errors:

- `63187-533` prints "Manufactured In Canada By: Teva Canada Limited". The parser missed it and reported the "Manufactured For" company. This was fixed, so the second figure is no longer a blind result.
- `60505-6124` prints two columns that run together. The parser reported Qilu Antibiotics, the second company listed, instead of Qilu Pharmaceutical. It is still counted as an error.

After the fix, 40 more labels were drawn with seed 777 and read beside the parser's output. 35 named a maker and all 35 were right on role and company. The other 5 had none. One statement carried a print code, since removed. This reading was not blind.

The five country gaps are blanks, not wrong countries. The country was printed before the statement or after another company.

This was one reader. A second reader has not checked the file.

### 4. Stage

The audit reads each raw label with regular expressions and compares FDA's operation names with the stages the dataset gives. All 100 labels agree.

| Stage | Precision | Recall |
| --- | ---: | ---: |
| API manufacture | 5/5 | 5/5 |
| Finished dose | 32/32 | 32/32 |
| Repack or relabel | 39/39 | 39/39 |

Five API labels are too few to be sure of that row (95% interval 56.6 to 100%). This tests how we read the label, not whether the label is right.

## Corrections, v3 to v6

| Version | What was wrong | Effect |
| --- | --- | --- |
| v3 | A BSI certificate for amoxicillin API was credited to finished products whose labels declare no API site | 33 product credits removed: 32 amoxicillin and 1 combination |
| v6 | "Only product" claims came from FDA's free-text names | 74 false claims removed |
| v6 | Options led to sites with a pollution board order at Polepally | 445 products affected, 144 of them antibiotics. Now 0 |
| v6 | Active antibiotics without a ProPublica link were missing | 1,453 added. 285 gained a site from their label, 1,168 have none |
| v6 | Two Meitheal codes (`71288-031`, `71288-032`) were reused under a new application | Indexed without the old site |
| v6 | Leading zeros split one site into two | Four IDs corrected |
| v6 | A reviewer's comment appeared in Aurobindo's public summary | Moved to `internal_audit_note` |

## Indian orders: what the filing supports

The five matches were read against the 92-page Telangana State Pollution Control Board report of 11 October 2023. The saved copy is byte-identical to the tribunal's [published file](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) (SHA-256 `c529ac04…24ae`). Three points differ from the summary this work started from:

- **Amneal Oncology sends its wastewater to MANA CETP in Mallapur**, not PETL in Patancheru (p. 51, 54, 56). The other four use PETL. A later ministry site report describes PETL for the zone in general.
- **The filing contradicts itself on Aurobindo Unit VII's payment.** It says every unit paid (p. 8, 12). The unit's own table says the compensation was not deposited (p. 75).
- **The filing does not list who appealed.** It names "Aurobindo Pharma Limited & others", so the other four records say their part in the appeals is not stated.

A 2023 document cannot show that the later case is still open. That comes from a ministry [affidavit of November 2025](https://www.greentribunal.gov.in/sites/default/files/news_updates/OA%20No.%2024%20of%202023%20Additional%20Affidavit%20of%20R-1.pdf). Its status after that date was not checked. Two Hetero sites at the same address were left out because the filing and FDA use different unit numbers.
