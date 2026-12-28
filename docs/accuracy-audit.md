# Accuracy audit

This audit checks the v6 dataset against raw inputs. It uses separate code from the build, and one person's reading of 100 labels. **The sample below is the v6 sample, and its figures are unchanged.** What was rerun for v8.0.0 is [listed separately](#what-was-rerun-for-v800), and so is a [second pass by an AI reviewer](#second-pass-by-an-ai-reviewer-v801). That reviewer is not a person, so the audit still has only one human reader. The [correction log](#corrections-v3-to-v8) runs to v8. It covers how well the data repeats its sources. It says nothing about how much antibiotic any site discharges.

Rerun it after a build, with the source cache present:

```sh
python3 pipeline/accuracy_audit.py            # every figure below
python3 pipeline/accuracy_audit.py --context  # the label text to read when the sample changes
```

## Sample (v6)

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

## Results (v6)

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

An AB rating normally needs a second application, so a true sole source rarely has one. Two v6 products (`65862-751` and `65862-698`) still had no other labeler in our index. In v7, with AP-rated products compared too, eight do. The Orange Book lists three and two other applications for them, and `orange_book_other_applications` records that. They must not be described as the only product.

Grouping needs an exact application and strength match. Products whose NDC strength is written differently, such as "10 mg/g" for "1%", get no group and no options. In v6, 2,897 of 4,471 antibiotics had a group. In v7, which also resolves injectable strengths, 3,249 do.

### 3. Maker statements in label text

`label_prose_maker` holds the label's own words, such as "Manufactured by: Lupin Limited, Goa 403722, India". In v6 and v7 it was never matched to a factory. In v8 it can add an [unconfirmed link](#new-in-v8-not-audited-by-a-person). It still never earns certification credit.

One reader recorded the role, company and country for all 100 labels from the label text, before seeing the parser's answers for them. The readings are in [`accuracy_review.csv`](../pipeline/accuracy_review.csv). "Manufactured by" outranks "Manufactured for", which outranks "Distributed by". A repackager's own statement does not count. A label naming two unrelated makers should give no answer. A wrong role or company counts against both precision and recall.

81 labels name a maker and 19 do not. The parser stayed silent on all 19. The first pass made two errors:

- `63187-533` prints "Manufactured In Canada By: Teva Canada Limited". The parser missed it and reported the "Manufactured For" company. This was fixed, so the second figure is no longer a blind result.
- `60505-6124` prints two columns that run together. The parser reported Qilu Antibiotics, the second company listed, instead of Qilu Pharmaceutical. It is still counted as an error here. Version 8.0.1 reads the columns correctly.

After the fix, 40 more labels were drawn with seed 777 and read beside the parser's output. 35 named a maker and all 35 were right on role and company. The other 5 had none. One statement carried a print code, since removed. This reading was not blind.

The five country gaps are blanks, not wrong countries. The country was printed before the statement or after another company.

This was one reader. No second person has checked the file.

### 4. Stage

The audit reads each raw label with regular expressions and compares FDA's operation names with the stages the dataset gives. All 100 labels agree.

| Stage | Precision | Recall |
| --- | ---: | ---: |
| API manufacture | 5/5 | 5/5 |
| Finished dose | 32/32 | 32/32 |
| Repack or relabel | 39/39 | 39/39 |

Five API labels are too few to be sure of that row (95% interval 56.6 to 100%). This tests how we read the label, not whether the label is right.

## What was rerun for v8.0.0

`python3 pipeline/accuracy_audit.py` was run on the v8.0.0 dataset on 26 December 2026. These checks are done by machine, on the whole index:

| Check | v6 | v7.0.0 | v8.0.0 |
| --- | ---: | ---: | ---: |
| Site links: at least one site in common | 2,067/2,085 = 99.1% | 2,067/2,085 = 99.1% | 2,095/2,113 = 99.1% (98.7 to 99.5%) |
| Site links: every historical site is on the label | 2,055/2,085 = 98.6% | 2,055/2,085 = 98.6% | 2,083/2,113 = 98.6% (98.0 to 99.0%) |
| Orange Book group belongs to the product's own application | 3,570/3,570 = 100% | 3,922/3,922 = 100% | 3,922/3,922 = 100% (99.9 to 100%) |
| "Only product" claims contradicted by the Orange Book | 0 | 0 | 0 |
| Products offered an option from a site with an Indian order | 0 | 0 | 0 |

**The label reading was not repeated.** The same seed draws a different sample from each new index, because the groups change size. For v8.0.0 the script lists 95 newly drawn labels that no person has read. An AI reviewer has since read them, as described next. Checks 3 and 4 above stand for v6 only.

**One v7 sample row failed the strength check, 69/70.** The v8 sample passes 68 of 68, but only because it did not draw this product. The script has not changed. `72485-418` is ampicillin and sulbactam, listed as "10 g/15g + 5 g/15g". The Orange Book lists "EQ 10GM BASE/VIAL;EQ 5GM BASE/VIAL". The amounts agree, but the audit's own strength reader cannot read a denominator in grams. Its group does belong to its own application. We count the row as a failure of the check until the script handles that form.

This says nothing new about AP-rated strength matching in general. No person has compared the 354 newly grouped injectables with their package labels.

## Second pass by an AI reviewer (v8.0.1)

**The reviewer was an independent AI model (Claude), not a human second reader.** It was a separate, read-only session that checked the v8.0.0 dataset on 26 December 2026 and changed no code. Do not cite this as a second person's reading. The [AI-assisted readings and findings](v801-ai-label-audit.json) cover v8.0.0 (`b454b6e`), before both parser fixes. No practitioner review is included.

To reproduce the maker and country counts from the repository root with that commit available locally, score the original labels against the saved readings. The current parser has already been tuned on these examples.

```sh
python3 - <<'PYTHON'
import json
import subprocess
from pathlib import Path
from pipeline.accuracy_audit import score_prose

audit = json.loads(Path("docs/v801-ai-label-audit.json").read_bytes())
labels = json.loads(subprocess.check_output(["git", "show", "b454b6e:web/public/data/spl_evidence.json"]))
rows = audit["label_audit_summary"]["readings"]
review = {r["ndc"]: dict(r, country=r["country"] or "") for r in rows}
print(score_prose([(r["stratum"], r) for r in rows], labels, review))
PYTHON
```

| Check on v8.0.0 | Result | 95% interval |
| --- | ---: | ---: |
| Label-text links approved as matching one registered factory | 188/194 | |
| Maker statement, precision, 95 newly sampled labels | 77/79 = 97.5% | 91.2 to 99.3% |
| Maker statement, recall, same labels | 77/81 = 95.1% | 88.0 to 98.1% |
| Country beside a correct maker statement | 75/77 = 97.4% | 91.0 to 99.3% |
| Stage: API, finished dose and repack, against raw label text | 100/100 | 96.3 to 100% |

The 95 labels gave 77 true positives, 2 false positives, 4 misses and 14 correct silences. A wrong role or company counts as both a false positive and a miss. **These rates describe the parser before the v8.0.1 fixes.** "Approved" means that the printed firm and place fit one active registration for manufacture. It does not prove that the product was made there. The reading was not fully blind: some parser output had been seen earlier, and 3 readings were corrected against the raw label after comparison. The stage check is done by machine.

**Six label-text links were withdrawn, 194 → 188.** None was shown to name a wrong factory. Each failed the claim that only one factory fits.

- `60505-4946`, `60505-4947`, `60505-6124` and `60505-6125` name two Qilu plants in Jinan, each under its own "Manufactured by:" heading. The first sat in a table column beside "Manufactured for:", and the parser lost it. Both are now read, and a label that names two plants gets no link.
- `60505-4833` and `60687-969` print "Apotex Inc., Toronto, Ontario, Canada M9L 1T9". That is a company address. `51407-321` prints it too, but its label declares manufacture in Richmond Hill, and `60505-4775` lists only a site in Etobicoke. The rule is gone.

The earlier check of these rules against labels that declare an ID could not have caught this. It asked whether the matched site was among the declared ones, not whether it was the only one.

**The parser defects it found are fixed by general rules.** 82 products now carry a different maker statement. 9 of them had none before, and none lost its statement:

| Defect | Example | Products the reviewer listed |
| --- | --- | ---: |
| "Distributor:" was not seen as a heading, so the distributor's US address became the maker's country | `51655-490`, Yiling in Shijiazhuang, China | 16 |
| The same, with the whole statement missed | `43598-326` | 7 |
| "Manufactured by" and "Manufactured for" in side-by-side columns gave the maker the wrong role | `60505-0363` | 15 |
| The same, with nothing read | `71205-420` | 2 |
| "Made in China" printed after a second company was not credited to the maker | `0143-9430`, `62135-615` | 2 |
| A nebulizer's maker was reported as the drug's | `71558-590` | 1 |
| Another product's package panel supplied the role and country | `50419-773` | 1 |

On the same 95 readings after both patches, the parser agrees on 81 maker statements and 14 silences, including all 81 countries or blanks. Against the person's v6 readings it agrees on 81 of 82 reported statements and misses none. The extra statement is `43598-413`, which prints "Distributor: Dr. Reddy's Laboratories Inc." and which the person left blank. Three country fields also differ from that reader's answers. **These are regression checks.** Only a fresh sample can measure accuracy on new labels.

### What changed in v8.0.2

- Three flattened labels (`68071-1588`, `72189-108`, `80425-0239`) now retain “Canada” beside Apotex Inc. The first column prints a Canadian province and the other ends in a US ZIP code. No other maker statement changed across the 4,468 published label records.
- Eight FEIs now show a manufacturing address. Apotex (`3002906944`) still shows 150 Signet Drive under the general rule. Operations changed for 32 FEIs because they now cover all active rows. ONY and Amneal retain the addresses that match their EPA records.
- All 120 earlier EPA matches, 16 BSI sites, 14 E-PRTR sites and 188 label-text matches retain their addresses and links. Carlsbad Technology's manufacturing address at 5923 Balfour Court also matches [EPA registry 110028198439](https://echo.epa.gov/detailed-facility-report?fid=110028198439). This adds regulatory evidence for 17 products. No tier, flag or option changed.
- ProPublica's raw coverage now counts the CSV before removing two reassigned rows or adding any label evidence.

The following addresses and FEI-wide operation lists changed from v8.0.1 (`f2f31ea`). An FEI can cover several buildings, so a listed operation may take place at a different address.

| FEI | Registered address before → after | Registered operations before → after |
|---|---|---|
| `1220423` | 68 New York Avenue, Framingham, Massachusetts (MA) 01701, United States (USA) → 45 New York Avenue, Framingham, Massachusetts (MA) 01701, United States (USA) | ANALYSIS → ANALYSIS, API MANUFACTURE, MANUFACTURE |
| `1000135190` | 5922 FARNSWORTH CT, Carlsbad, California (CA) 92008, United States (USA) → 5923 BALFOUR CT, Carlsbad, California (CA) 92008, United States (USA) | LABEL, PACK → ANALYSIS, LABEL, MANUFACTURE, PACK |
| `3001237796` | 1135 Performance Parkway, Columbia, South Carolina (SC) 29203, United States (USA) → 1 Technology Circle, Columbia, South Carolina (SC) 29203, United States (USA) | LABEL, PACK, REPACK → ANALYSIS, LABEL, MANUFACTURE, PACK, REPACK |
| `3002807586` | B28 Charnwood Campus 10 Bakewell Road, Loughborough, Leicestershire LE11 5RB, United Kingdom (GBR) → Derby Road, Loughborough, Leicestershire LE11 5SF, United Kingdom (GBR) | ANALYSIS → ANALYSIS, API MANUFACTURE, LABEL, MANUFACTURE, PACK, RELABEL, REPACK |
| `3009057557` | Rm. A342, A334, A335, A356, A338 and A339, 3F, No. 16, Kehu 1st Rd., Huwei Township, Yunlin County,  632007, Taiwan (TWN) → No. 8, Kehu 1st Rd., Huwei Township, Yunlin County,  632007, Taiwan (TWN) | ANALYSIS → ANALYSIS, LABEL, MANUFACTURE, PACK |
| `3015009021` | 257, Lishizhen Road, Pilot Free Trade Zone, Shanghai, -Select State- 201203, China (CHN) → 1090, Halei Road, Pilot Free Trade Zone, Shanghai, -Select State- 201203, China (CHN) | ANALYSIS, LABEL, PACK → ANALYSIS, API MANUFACTURE, LABEL, MANUFACTURE, PACK |
| `3015156709` | 12395 S Belcher Rd, STE 360, LARGO, Florida (FL) 33773, United States (USA) → 12393 S Belcher Rd, Ste 450, Largo, Florida (FL) 33773, United States (USA) | PACK → ANALYSIS, LABEL, MANUFACTURE, PACK |
| `3036012598` | 1880 McFarland Parkway Suite 115-A, Alpharetta, Georgia (GA) 30005, United States (USA) → 1880 McFarland Pkwy Ste 110, Alpharetta, Georgia (GA) 30005, United States (USA) | LABEL, PACK, RELABEL, REPACK → LABEL, MANUFACTURE, PACK, RELABEL, REPACK |

## New in v8, not audited by a person

Version 8 adds evidence that this audit does not cover. Treat each figure as untested unless it says otherwise.

| Addition | Count | What was checked, and what was not |
| --- | ---: | --- |
| Links from a maker and place printed on a label | 188 products | Each rule in `prose_sites.py` was reviewed by hand against FDA's registrations. An AI reviewer approved these 188 and rejected 6 others, now withdrawn. No second person has checked them. Every link is marked unconfirmed and passes on no site record |
| Same-application leads | 88 products | Tested by machine on labels that name their own maker: 9 of 589 single-site leads were wrong (1.5%). Those labels may be easier than the 88, so that is a guide and not their error rate. 8 leads name more than one site |
| Links two steps from the label | 14 products | Every step must have the same application, ingredients, strength, route and form. Not read by a person |
| EPA matches made by hand | 41 sites | Each rests on a permit record that names the FDA firm at the FDA address. 24 of the 121 matched sites carry a note about what the counts mean |
| E-PRTR archive | 14 sites | Matched by hand on name, street, city and postal code. Figures end in 2019 |
| Company reports | 30 companies | Read once, some only in part, as each entry says. No antibiotic result was found in any. That does not prove none exists |

## Corrections, v3 to v8

| Version | What was wrong | Effect |
| --- | --- | --- |
| v3 | A BSI certificate for amoxicillin API was credited to finished products whose labels declare no API site | 33 product credits removed: 32 amoxicillin and 1 combination |
| v6 | "Only product" claims came from FDA's free-text names | 74 false claims removed |
| v6 | Options led to sites with a pollution board order at Polepally | 445 products affected, 144 of them antibiotics. Now 0 |
| v6 | Active antibiotics without a ProPublica link were missing | 1,453 added. 285 gained a site from their label, 1,168 have none |
| v6 | Two Meitheal codes (`71288-031`, `71288-032`) were reused under a new application | Indexed without the old site |
| v6 | Leading zeros split one site into two | Four IDs corrected |
| v6 | A reviewer's comment appeared in Aurobindo's public summary | Moved out of the published text. v7 does not publish reviewer comments at all |
| v7 | An option could be sold under the product's own ANDA, so it was the same source under another label | 75 → 0 products offered one |
| v7 | A US EPA flag reached products through an address match alone | 25 → 0 products at Teva's Fairfield site. With 5 more at CorePharma, Middlesex, 30 → 0 in all |
| v7 | Options could rest on a site known only from an address match | 822 → 0 products offered one |
| v7 | An injected listing shared an Orange Book group with an oral product. Both were azithromycin suspensions that FDA lists as "parenteral" | 2 → 0 |
| v7 | Products tied to a Polepally unit that sends wastewater to PETL carried no product-level flag | 166 of 166 antibiotics now carry a regulatory order flag and a regional flag. This describes routing, not a measurement |
| v7 | Most AP-rated injectables had no Orange Book group, because their strengths are written differently | 360 → 714 with a group. 705 have an equivalent under another application, and 66 have a more-documented option |
| v7 | Companies were credited with public reporting without publishing results | Pfizer, Viatris and Fresenius Kabi no longer earn `company_disclosed` |
| v7 | Certificates were credited through an address match that no label text supports | 6 amoxicillin/clavulanate products lost Kundl's KM 797867. Total credits 80 → 76, after 2 new ones from source labels |
| v7 | Sites closed or no longer registered looked like current ones | `registration_active` uses FDA's expiration date. 10 of Teva's 19 linked sites are current |
| v7 | A copy of BSI's directory was published with the code | Removed. 56 reviewed certificates remained, each linked to BSI's own page |
| v8 | EPA records were matched only where EPA's display name equals FDA's. EPA often shows a former occupant, so 41 US sites looked as if they had no record | 78 → 120 sites matched, and 25 → 36 flagged. 149 products moved from `undisclosed` to `epa_flagged` |
| v8 | Counts from EPA were shown without what qualifies them. Cerovene's 3 formal actions are one case recorded in two systems | `epa_caveat_note` stands beside the counts, in letters and in the brief |
| v8 | A site card said "Below our threshold" for a flagged EPA site when only an unconfirmed address tied the product to it | 30 products. The card now says that the site meets the threshold and the product does not carry the flag |
| v8 | 63187-320 has makers on its source's label, but the page said only that a declaration was "on record" | The names are shown, with a note that they carry no facility ID |
| v8 | We followed a repackager's source for one step only, and only where the label declared repacking | 106 more products reach a label that names the maker by ID |
| v8 | The page said that O.A. 24/2023 was pending in November 2025, and nothing later | Listed for final hearing on 19 August 2026. No later order, stay or dismissal found through 24 December 2026 |
| v8.0.1 | Six label-text links claimed one factory where the label named two plants or only a company address | 194 → 188 links. 636 → 642 antibiotics with no factory on record |
| v8.0.1 | Label text gave the wrong country, role or company, as [listed above](#second-pass-by-an-ai-reviewer-v801) | 82 products carry a corrected or fuller statement. 0 tiers and 0 options changed |
| v8.0.1 | The pipeline ranked `hotspot_undisclosed` below `epa_flagged`, and the app did the reverse | One order in both, with `epa_flagged` last. No published tier changed |
| v8.0.2 | The displayed registration could omit manufacturing operations or show a packing or laboratory address | 8 address changes, 32 operation lists expanded, 120 → 121 EPA matches |
| v8.0.2 | Flattened columns lost the maker's country | 3 Apotex statements regained Canada |
| v8.0.2 | ProPublica coverage included label-derived records | 47,891 → 47,705 raw rows and 39,817 → 39,008 distinct NDCs |

The v7 counts compare the committed v6.1.0 dataset with the v7.0.0 dataset, product by product. Each "→ 0" row counts products that had at least one such case, so one product can appear in several rows. The v8 counts compare v7.0.0 with v8.0.0 in the same way, and each patch compares with the preceding release.

## Indian orders: what the filing supports

The five matches were read against the 92-page Telangana State Pollution Control Board report of 11 October 2023. The saved copy is byte-identical to the tribunal's [published file](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) (SHA-256 `c529ac04…24ae`). Three points differ from the summary this work started from:

- **Amneal Oncology sends its wastewater to MANA CETP in Mallapur**, not PETL in Patancheru (p. 51, 54, 56). The other four use PETL. A later ministry site report describes PETL for the zone in general.
- **The filing contradicts itself on Aurobindo Unit VII's payment.** It says every unit paid (p. 8, 12). The unit's own table says the compensation was not deposited (p. 75).
- **The filing does not list who appealed.** It names "Aurobindo Pharma Limited & others", so the other four records say their part in the appeals is not stated.

A 2023 document cannot show that the later case is still open. That comes from a ministry [affidavit of November 2025](https://www.greentribunal.gov.in/sites/default/files/news_updates/OA%20No.%2024%20of%202023%20Additional%20Affidavit%20of%20R-1.pdf). The tribunal's [cause list](https://www.greentribunal.gov.in/sites/default/files/cause_list_documents/Cause%20list%2019.08.2026.pdf) puts it down for final hearing on 19 August 2026. We found no later final order, stay or dismissal in the Southern Zone lists through 24 December 2026. Not every date had a list, so that is not proof that there was none. Two Hetero sites at the same address were left out because the filing and FDA use different unit numbers.
