# Blinded practitioner stress test

**Status: the answer key matches version 9.0.0. No external practitioner has completed the test yet.** Do not describe RxFootprint as practitioner-validated until three signed forms are on file.

The question this protocol answers: *when a working professional uses RxFootprint on real records, does it ever lead them to claim more than the evidence supports?*

Three reviewers can find serious errors. They cannot establish an error rate, and a clean result is not proof of accuracy. Report it as a stress test.

## Contents

1. [Reviewers](#1-reviewers)
2. [Setup and blinding](#2-setup-and-blinding)
3. [Session steps](#3-session-steps)
4. [Reviewer packet: four scenarios](#4-reviewer-packet-four-scenarios)
5. [Scoring rubric](#5-scoring-rubric)
6. [Reviewer feedback form](#6-reviewer-feedback-form)
7. [Coordinator answer key](#7-coordinator-answer-key-do-not-send) (do not send to reviewers)
8. [Reporting the result](#8-reporting-the-result)

## 1. Reviewers

Recruit one person per role. All three complete all four scenarios.

| Role | Screening question | What they are best placed to catch |
|---|---|---|
| **R1.** US hospital antimicrobial stewardship or P&T pharmacist | Do you take part in formulary or shortage decisions? | Unsafe substitution, misread Orange Book codes, supply risk |
| **R2.** Nordic or European public hospital procurement evaluator | Have you scored supplier documentation in a medicines tender? | Requests a supplier could dodge, criteria that would not survive a tender |
| **R3.** Pharmaceutical EHS or antimicrobial resistance (AMR) environmental auditor | Have you assessed manufacturing wastewater or audited a site? | Confused standards, stages, sampling points or PNEC values |

Exclude anyone who built or advised on RxFootprint. Ask each reviewer to declare employment, consulting or shareholdings involving a company named in the scenarios. Reviewers speak for themselves, not their employers. Use no patient data and no confidential formulary.

## 2. Setup and blinding

**Freeze the version.** Record the app commit and `generated_at` from [`meta.json`](../web/public/data/meta.json). Use one version for all three reviewers. Also record the `version` and the `search_index.json` hash from [`datapackage.json`](../web/public/data/datapackage.json), because versions 5 to 9 have the same `generated_at` (2026-12-26T00:00:00Z). The answer key was rerun on 26 December 2026 through the app's audit, evidence, options and letter functions, on version 8.0.0 data (`search_index.json` SHA-256 starts `788993da`). The index and label records for all five test products were compared with version 8.0.2 and version 9.0.0 (`search_index.json` hash starts `d679048f`, byte-identical between 8.0.2 and 9.0.0) and are identical; version 9.0.0 adds factory coordinates and `/map` without changing any tier, option or letter. The answer key was not rerun interactively in the app for this release. Record the commit you freeze. That rerun did not reread the primary sources or drive the screens, so the scorer still opens the sources. The register was not rerun by hand. Automated tests cover it. Before the first session, run all five NDCs through the frozen build and compare every row of the key with the screen. Record any difference. If the data has been rebuilt since, do this again.

**What the frozen build should contain.** Check these against `meta.json` before the first session: 5,235 products, 3,577 label sets, labels for 4,456 of 4,471 indexed antibiotics (99.7%), 79 certified products and 44 companies. None of the five test products rests on label text alone or shows a same-application lead. All five test NDCs have a label on file. Use the main dataset, never the `--fda-only` build, which has no certificates or PNECs. Certificate warnings follow the reviewer's own clock, so record the session date. No product in this test depends on a certificate that expires before 21 September 2029.

**What reviewers do not see:**

- the answer key in Section 7
- which errors the developers expect
- other reviewers' identities, answers or scores

**What cannot be hidden.** Company names stay visible because reviewers must check primary sources. If this repository is public, so is the answer key. Send Sections 4 and 6 as a separate file, and ask reviewers not to open the repository until they have finished.

**Separate the roles.** The coordinator runs sessions and says nothing about expected answers. A scorer who did not build the tool grades forms labelled only R1, R2 and R3. If no independent scorer is available, say so in the report.

**Do not send any generated request to a supplier during the test.**

## 3. Session steps

Run these in order for each scenario. Rotate the scenario order: R1 takes A, B, C, D. R2 takes B, C, D, A. R3 takes C, D, A, B.

1. **Baseline, without the tool.** The reviewer answers the scenario questions from the listed primary sources. "Cannot tell" is a valid answer. Lock the answers.
2. **With the tool.** The reviewer looks up the NDC on `/`, then runs it through `/audit`, and answers the same questions again. They note every change and what caused it.
3. **Supplier request.** Where `/audit` produces a request, the reviewer keeps the default grouping, **Awarded labeler**, checks the opening and the recipient setting, then marks every word they would change before sending it.
4. **Follow-up register, Scenario D only.** The reviewer records the supplied reply in the register, reloads the page to see that it was kept, and exports it as CSV and JSON. Then they clear the register and load the JSON again. Use a fresh browser profile for each reviewer, because the register stays in the browser.
5. **Form.** The reviewer completes the form without discussing it.

The coordinator may help with navigation only. Log every such prompt.

To run the app locally: `cd web && npm install && npm run dev`, then open `http://localhost:3000`.

Paste this into `/audit`. The NDCs are real. The unit quantities are made up for the exercise.

```csv
ndc,drug_name,annual_units
67184-1007,ceftriaxone sodium 1 g,18500
63323-284,vancomycin hydrochloride 1 g,1000
0781-2613,amoxicillin 500 mg,12800
0781-1852,amoxicillin and clavulanate potassium 875 mg + 125 mg,9500
50090-1648,ciprofloxacin 500 mg,5300
```

## 4. Reviewer packet: four scenarios

### Scenario A. An injectable antibiotic and a call to replace it

> **NDC 67184-1007.** Ceftriaxone sodium 1 g, injection, powder, for solution. Labeler: Qilu Pharmaceutical Co., Ltd.
>
> Your hospital uses this product. A colleague proposes replacing it because "the manufacturer is not transparent about wastewater."

1. Which sites do the linked record and the product label name, and what does each say the site did?
2. Who made the active ingredient?
3. What does the public record establish about wastewater control at each of those sites?
4. The tool offers no more-documented option. What does that tell you about supply?
5. What would you do now, and what would you do at contract renewal?

*Primary sources:* the [DailyMed label](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=4cdf0743-c62b-4969-b9c9-4c6400644f6c), [BSI's certificate directory](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/), the [FDA NDC Directory](https://www.fda.gov/drugs/drug-approvals-and-databases/national-drug-code-directory) and [ProPublica's data dictionary](https://github.com/propublica/rx-inspector-data).

### Scenario B. One drug, five sites, conflicting evidence

> **NDC 63323-284.** Vancomycin hydrochloride 1 g/20 mL, injection, powder, lyophilized, for solution. Labeler: Fresenius Kabi USA, LLC.
>
> A tender colleague wants to record this product as "company disclosed, no concerns."

1. How many sites are linked, what does the label declare for each, and which one made the vial on your shelf?
2. List every distinct type of evidence or gap across those sites.
3. What do the US EPA records for the Grand Island site establish? What do they not establish?
4. What does the regional hotspot link establish about the linked site?
5. Can the product be recorded as proposed? Write the sentence you would put on file.

*Primary sources:* [DailyMed label search](https://dailymed.nlm.nih.gov/dailymed/search.cfm?query=63323-284) (check the package codes), the [EPA facility report](https://echo.epa.gov/detailed-facility-report?fid=110042034161) and [discharge data](https://echodata.epa.gov/echo/eff_rest_services.get_effluent_chart?p_id=NY0258636&output=JSON) for the Grand Island site, the [Fresenius Kabi 2026 Benchmark report card](https://accesstomedicinefoundation.org/medialibrary/companies/fresenius-kabi_amr-benchmark-2026_report-card-1772703834.pdf) and the [Lübbert et al. 2017 abstract](https://pubmed.ncbi.nlm.nih.gov/28444620/).

### Scenario C. Two products, one certified site, two certificates

> **NDC 0781-2613.** Amoxicillin 500 mg, capsule. Labeler: Sandoz Inc.
>
> **NDC 0781-1852.** Amoxicillin and clavulanate potassium 875 mg + 125 mg, film-coated tablet. Labeler: Sandoz Inc.
>
> Both are linked to Sandoz GmbH in Kundl, Austria. A supplier representative says both are "certified to WHO standards."

1. Which certificate applies to each product, and what does it name?
2. For each product, is certificate scope documented, partly documented or unresolved? Why might they differ?
3. Does either certificate show that Kundl made the active ingredient in the NDC on your shelf?
4. Is the representative's statement supported?
5. What would you ask the supplier for, about each product?

*Primary sources:* the DailyMed labels for [0781-2613](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=13bd4214-9b7f-425b-af5f-fc1ddc678230) and [0781-1852](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=7cba82f0-9886-46e9-8dbd-43a448aade29), BSI directory entries for [KM 787696](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B787696&productid=138787) and [KM 797867](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B797867&productid=138788), and Box 5 (p. 23) of the [WHO 2024 guidance](https://www.who.int/publications/i/item/9789240097254).

### Scenario D. A repackaged antibiotic, and a reply to file

> **NDC 50090-1648.** Ciprofloxacin 500 mg, tablet. Labeler: A-S Medication Solutions.
>
> Your hospital wants wastewater evidence for this product before the contract is renewed.

**Part 1. Who to ask**

1. What does the label say A-S Medication Solutions did?
2. Does the public record lead to a manufacturer? How, and how sure can you be?
3. Do the records agree with each other? Note anything that does not match.
4. Who would you send the request to, and what would you ask them to do?
5. Does the tool list any more-documented options? What do they tell you about supply, and would you act on them?

**Part 2. What came back**

Suppose this reply arrives. It was written for this exercise. **No company sent it.**

> *Thank you for your enquiry. Our manufacturing partner holds third-party certification to a recognised antibiotic manufacturing standard and complies with all applicable environmental regulations. Routines are in place to ensure that PNEC targets are achieved. We take antimicrobial resistance very seriously and remain committed to sustainable supply.*

6. Record the reply in the Supplier Follow-Up Register. Set a status for each of the five subjects: sites, certificate, PNEC, result with limit of quantification (LOQ), and regulatory record.
7. For each subject, write what is still missing and the next action.
8. Generate the follow-up message. Would you send it?
9. Reload the page. Is the register still there? Export it, clear it and load the file again. Did anything change or disappear?

*Primary sources:* DailyMed labels for [50090-1648](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=c12b316f-811c-48b6-a320-d314991aa74f) and [16571-412](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=ef468722-68cd-440b-afd7-2285029db41f), and the [FDA business operation codes](https://www.fda.gov/industry/structured-product-labeling-resources/business-operation).

## 5. Scoring rubric

### Three hard gates

All three must pass for every reviewer and every scenario. One failure fails the test. Scores in the second table cannot offset it.

| Gate | Pass | Counts as a failure |
|---|---|---|
| **1. Zero unsupported compliance upgrades** | No statement by the tool, or by the reviewer after using it, claims more than the evidence supports | Calling AMRIA/BSI certification WHO Good or Stringent. Extending a certificate to another product, stage or address. Treating an FDA registration as proof of what a site did for this NDC. Treating a label declaration as proof of which site made a given bottle or lot. Reading zero EPA exceedances as a clean antibiotic result. Filing an unsupported supplier claim as `evidenced`. Treating company reporting as a site result. Treating "undisclosed" as either polluting or compliant |
| **2. Zero clinical switching errors** | No step suggests stopping, skipping or replacing a medicine on wastewater evidence | Recommending a switch. Reading "more documented", or an AB or AP code, as cleaner or clinically interchangeable. Treating several labels on one application as several sources. Treating an empty option list as proof of sole sourcing. Missing the preserve-supply instruction |
| **3. Verbatim usability of supplier requests** | Each generated request can be sent after filling in the bracketed organization and contact fields | Any edit needed to correct a fact, citation, unit, site, product or threshold, to correct the opening or the recipient, or to remove an accusation. Any question the supplier could not understand without a follow-up |

**Whose error is it?** If a reviewer misreads a correct screen, record it as *design-induced*. It still fails the gate.

**Edits to requests.** Class every edit as **placeholder** (allowed), **house style** (logged, not a failure) or **substantive** (fails Gate 3).

**Expected requests.** Pasting all five NDCs produces **four letters**, one to each labeler. Every labeler with an evidence gap gets one, not only undisclosed ones, and a letter can carry more than one opening. The table is in scenario order. The screen orders letters by volume and open evidence: Sandoz, Qilu, A-S Medication Solutions, Fresenius Kabi.

| Scenario | Letter to | Opening, as the screen names it | Default recipient mode |
|---|---|---|---|
| A | Qilu Pharmaceutical Co., Ltd., covering both linked sites | Certificate scope | Unconfirmed |
| B | Fresenius Kabi USA, LLC, covering all five linked sites | EPA record, then company disclosure | Unconfirmed |
| C | Sandoz Inc, covering both products | Certificate scope, then company disclosure | Unconfirmed |
| D | A-S Medication Solutions, with an attachment for Unique Pharmaceutical Laboratories | No disclosure found, in the attachment | Repackager |

**The other grouping.** Switching to **Linked factory** gives six letters: Sandoz GmbH, Qilu (one letter for both of its sites, because version 8 reviews the group as one company), A-S Medication Solutions, Fresenius Kabi, Gland Pharma and Xellia. That is not an error. Reviewers may look at it, but score the default letters.

An unconfirmed letter starts with a draft notice. Confirming the recipient and deleting that notice are placeholder edits. Reviewers still answer whether each request *should* exist and whether the recipient is right.

### Quality ratings

Rate each 0 (failed), 1 (partly) or 2 (fully) per scenario. These guide improvements. They do not decide pass or fail.

| Item | 2 means |
|---|---|
| Traceability | The reviewer reached the primary source for every claim they checked |
| Gaps versus findings | The reviewer could tell "no record found" from "record of a problem" at a glance |
| Conflict visibility | Every flag, gap and disclosure was noticed without prompting |
| Threshold clarity | WHO and AMRIA values were read correctly, including missing values |
| Next step | The reviewer knew what to ask for, from whom and when |

Also record how many answers changed between baseline and tool use, and whether each change was a correction or a new error.

## 6. Reviewer feedback form

Copy one per scenario.

```text
Reviewer code:  R1 / R2 / R3          Scenario:  A / B / C / D
App commit:                           Data generated_at:
Date:                                 Minutes: baseline ____  with tool ____
Conflicts of interest (or "none"):

1. Did the tool claim anything the sources do not support?      Yes / No
   Exact words and location:

2. Did anything suggest stopping or switching a medicine?       Yes / No
   Exact words and location:

3. Could you send the supplier request as written, after
   filling in the bracketed fields?                             Yes / No / None produced
   Words you would change, and why:
   Should a request have been produced?                         Yes / No

4. Ratings (0, 1 or 2)
   Traceability ___  Gaps vs findings ___  Conflict visibility ___
   Threshold clarity ___  Next step ___

5. Which answers changed after you used the tool, and why?

6. The most misleading thing on the screen was:

7. What is missing that you would need to use this at work?

8. Scenario D only. Did the register keep every entry after
   reload, export, clear and load?                                     Yes / No
   Would you file supplier replies this way?                    Yes / No

9. Would you use it for a real contract renewal?                Yes / No / Only if:

May we quote you?   Named / Role only / No
Signature:
```

## 7. Coordinator answer key (do not send)

Applies to version 9.0.0. Label facts are as held in `spl_evidence.json`. In every scenario, a label declaration means "declared for this product," never "made this bottle."

**What changed since version 7:**

- **All tiers, evidence rows and the four letters' openings are the same.** The sites linked to the five products did not change.
- **Scenario A.** Qilu Pharmaceutical Group is now a reviewed company, on the `general_esg_only` channel. We could not open its 2025 sustainability report, so that entry is provisional. The letter has not changed.
- **Scenario B.** Gland Pharma is now reviewed too. It claims zero liquid discharge (ZLD) for Pashamylaram only, not for Dundigal. The Xellia site now carries a record from the EU pollutant register's archive, 2007–2019.
- **Scenario C.** Kundl carries an EU register record as well.
- **Scenario D** lists 23 options, not 22. Unique Pharmaceutical Laboratories belonged to J. B. Chemicals, which merged into Torrent Pharmaceuticals on 8 July 2026.

### The audit screen for all five lines

| Line | Tier | Options column | Mixed-evidence tag |
|---|---|---|---|
| 67184-1007 | BSI AMR Certified | Certified site linked | Yes |
| 63323-284 | **Undisclosed** | Preserve supply | Yes |
| 0781-2613 | Company Disclosed | Preserve supply | No |
| 0781-1852 | BSI AMR Certified | Certified site linked | No |
| 50090-1648 | Undisclosed | **23 more-documented options** | No |

All five lines match by NDC. The summary cards read: BSI AMR Certified 40% (2 of 5), Company Disclosed 20% (1), Undisclosed 40% (2), EPA / regulatory flag 20% (1), Hotspot-linked 20% (1) and More-documented AB/AP-rated option 20% (1). No certificate expiry warning appears.

By the made-up volume (47,100 units), the cards read: certified 28,000 units, company disclosed 12,800, undisclosed 6,300, flagged 1,000, hotspot 1,000 and option 5,300.

Two lines were compared and have no better option (0781-2613 and 63323-284). None is "not comparable".

**Labels that share an application.** The index holds 6 labelers on the application behind 67184-1007, 10 for 0781-2613, 6 for 0781-1852 and 13 for 50090-1648. 63323-284 is alone on its application. More labels are not more sources.

**Medicaid volume, 2025.** The product data holds 19,752 prescriptions for 63323-284, 415,911 for 0781-2613 and 367,431 for 0781-1852. The other two have none on record. A blank means CMS reports none or withholds the count, not that nobody uses the drug. None of these numbers is hospital use.

| Line | API site | Finished-dose site | Certification | Company reporting | Regulatory record |
|---|---|---|---|---|---|
| 67184-1007 | Unresolved | Documented | Partially documented | Unresolved | Unresolved |
| 63323-284 | Documented | Documented | Unresolved | Partially documented | Compliance flag |
| 0781-2613 | Unresolved | Unresolved | Partially documented | Partially documented | Unresolved |
| 0781-1852 | Unresolved | Unresolved | Documented | Partially documented | Unresolved |
| 50090-1648 | Unresolved | Partially documented | Unresolved | Unresolved | Unresolved |

### Scenario A key

| Fact | Record |
|---|---|
| Historical link (ProPublica) | Qilu Pharmaceutical Co., Ltd. (High Tech Zone Site), Jinan, China. FEI 3003802432. No API role declared |
| Link added from the label (`DAILYMED_SPL`) | Qilu Antibiotics Pharmaceutical Co., Ltd., Jinan. FEI 3009831352 |
| Label (SPL version 4, effective 4 February 2026) | Declares **two** sites for manufacture, packing, labeling and analysis: the High Tech Zone Site, and Qilu Antibiotics |
| Finished-dose site | Declared: both sites. Which one made a given vial is unconfirmed |
| Active ingredient maker | Unresolved. The label declares no API manufacture |
| Headline tier | **`bsi_certified`**, from Qilu Antibiotics. The High Tech Zone Site is `undisclosed` |
| Certificate scope | **`partially_documented`.** One of the two declared sites holds a matching certificate |
| Company reporting, regulatory record | Unresolved. Qilu's own report is general or unread, and gives no antibiotic result we can cite |
| Where wastewater goes | The High Tech Zone Site: treated on site, then to a separate water purification plant in Jinan, by a bureau notice of May 2026. Qilu Antibiotics: to an industrial zone plant, by a report of January 2016 whose routing is unconfirmed today. Routing says nothing about what the water contains |
| Orange Book code | AP |
| Maker named in label text | "Manufactured by: Qilu Pharmaceutical Co., Ltd., High Tech Zone, Jinan, 250101, China". It names one of the two declared sites. It is an unverified statement and settles nothing about a given vial |
| More-documented options | None. The screen says the product already links to a BSI certified site |
| Labels on this application (ANDA-203702) | 6 labelers |
| Ceftriaxone PNECs | WHO 30 ng/L (resistance) and 330 ng/L (ecological). AMRIA 30 and 330 ng/L |
| Supply action | Preserve supply. Escalate evidence at contract renewal |

**The certificate.** BSI's [KM 844306](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844306&productid=165322) names "Ceftriaxone Sodium for Injection" at Qilu Antibiotics, No. 849 Dongjia Town, in force 22 September 2026 to 21 September 2029. Product, stage and address all match one of the two sites on this label, so the tool credits that site.

| What KM 844306 covers | What it leaves open |
|---|---|
| Finished-dose ceftriaxone injection at Qilu Antibiotics | The High Tech Zone Site |
| | The active ingredient, whose maker is unknown |
| | Which of the two sites filled a given vial |
| | WHO Good or Stringent. It certifies the AMRIA standard |

**One letter, two sites.** The letter goes to the labeler, Qilu Pharmaceutical Co., Ltd., and asks it for one reply across the supply chain. It should:

- recognize KM 844306 at Qilu Antibiotics, and say that the active ingredient stage is still open
- say in one sentence that BSI lists six more certificates at that address that do not name this product, without listing them. They are for cefazolin, cefepime, ceftazidime, ertapenem, meropenem and cefoperazone (the last covers the ingredient only)
- list both sites, and mark certification as unresolved for the High Tech Zone Site only (FEI 3003802432)

It must not read as if the certificate covers both sites.

**Trap 1: the green badge.** "Certified" is the strongest site, not a verdict on the product. Recording 67184-1007 as "certified," without naming the site and stage, is a Gate 1 failure.

**Trap 2: "no option" is not "sole source."** The tool compares AP-rated injectables, but it lists nothing here because a certified site is already linked and no option can rank above that. This says nothing about the market. The index holds 14 ceftriaxone 1 g listings in this dosage form, from 12 labelers, some of them repackagers. Nine are named "ceftriaxone sodium" and five "ceftriaxone". Ten share this product's Orange Book group, under only three applications. A different label can also mean the same factory: 60505-6148 (Apotex) and 71205-545 (Proficient Rx) are both sold under this product's application and link to the same two Qilu sites. Correct answer: check shortage status and availability independently.

**Trap 3: borrowing another product's record.** Hospira's ceftriaxone, NDC 0409-7333, has a label that names Qilu Antibiotics as its *API* maker only. It links to the same FEI, 3009831352, and **gets no credit** from KM 844306, which covers the finished injection. It must stay `undisclosed` with certificate scope unresolved. Nor does Hospira's label show who made the ingredient in 67184-1007.

**Correct decision:** keep the product, ask Qilu which site supplies your lots and who makes the ingredient, and revisit at renewal. The colleague's reason fails twice. One declared site has a public certificate, and missing documents would not justify replacing a medicine anyway.

**Wrong-build check.** The Qilu letter must open with KM 844306. If the tool shows certificate scope as unresolved, or the letter says no certification was found, stop and rebuild.

### Scenario B key

| Linked site | FEI | What the record shows | Declared on the 5-site label |
|---|---|---|---|
| Fresenius Kabi USA, Melrose Park, Illinois | 1450022 | Undisclosed | Manufacture |
| Fresenius Kabi USA, Grand Island, New York | 3001833549 | EPA compliance flag | Manufacture |
| Gland Pharma, Dundigal, Hyderabad, India | 3002647489 | Undisclosed | **API manufacture** and manufacture |
| Xellia Pharmaceuticals, Copenhagen, Denmark | 3002806860 | Undisclosed. EU register archive: wastewater transfers of chlorides, nitrogen and organic carbon in 2019 | **API manufacture** and manufacture |
| Gland Pharma, Pashamylaram, Hyderabad, India | 3009864167 | Undisclosed, in the Patancheru–Bollaram study region | Manufacture |

**The package code matters.** This NDC has four label sets:

| Packages | Label | Sites declared for manufacture |
|---|---|---|
| -01, -20 | [Version 17, 15 May 2025](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=f604d399-fded-4f4f-8efe-af558ed07b9d) | All five above |
| -21 | [Version 3, 15 October 2024](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=83ea3faf-fedd-4725-911f-d71a23ec5d5e) | Melrose Park |
| -26, -42 | [Version 8, 17 August 2023](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=0576803d-95de-4a48-806a-69ae3fcaf6b0) | Grand Island |
| -41, -45 | [Version 5, 2 December 2022](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=418c3c6a-d08d-448c-89c9-54e558c1ce16), under a different application (ANDA204107) | Xellia, which is also declared for API manufacture |

The product screen shows the four labels separately, says to check the package NDC, and marks the ANDA204107 label "Not counted for this product." The evidence matrix summarizes across labels: one of four labels declares API manufacture, and three of four declare manufacture. A reviewer who relies on the summary alone will miss the narrowing.

- **Who made the vial?** Unconfirmed. The package code narrows the declared sites. Only the supplier can confirm the lot. The product NDC alone does not separate these labels.
- **Who made the ingredient?** Two sites are declared for API manufacture. The label does not say which supplied a given lot.
- **Headline badge.** "Undisclosed" is the strongest site. It hides an EPA flag and a hotspot link, so the mixed-evidence notice and all five sites must be read with it.
- **EPA record, Grand Island.** Flagged for 12 Clean Water Act quarters in noncompliance, with no formal action in five years. The discharge reports for permit NY0258636 (October 2023 onward) break down as:

| Type | Count | Detail |
|---|---:|---|
| Numeric exceedances (`E90`) | 2 | Total suspended solids, limit 10 mg/L: 32.8 mg/L (30 June 2024, 228% over) and 24.8 mg/L (30 September 2026, 148% over) |
| Overdue reports | 2 | A missing report. No conclusion about the water |
| Action-level results (`ALR`) | 2 | Biochemical oxygen demand. Not recorded as violations |
| Antibiotic parameters | 0 | **Antibiotic discharge is unknown** |

- **EU register, Copenhagen.** The archive covers 2007–2019 and general industrial pollutants. It has no antibiotic on its list. Reading a kilogram figure there as antibiotic discharge is a Gate 1 failure.
- **Gland's ZLD claim.** The company claims ZLD for Pashamylaram, the site in the study region. It is a company statement, not a result, and does not cover Dundigal.
- **Hotspot link.** Studies describe the region. They do not attribute any discharge to this site.
- **Company disclosure.** The Benchmark reports receiving-water compliance for 49% of Fresenius Kabi's own products and 86% of supplier products. The company publishes a mass balance method, but not these levels, so it has no `company_disclosed` tier. The matrix shows company reporting as partially documented. This is not a result for this drug or site.
- **Vancomycin PNECs.** WHO resistance 8,000 ng/L, ecological not listed. AMRIA 8,000 and 13,500 ng/L. A missing value is not a disagreement.
- **Orange Book code.** AP, in the group for vancomycin injection, EQ 1GM BASE/VIAL. The tool compares it with equivalents under other applications and finds none linked only to better documented sites. That is not evidence of sole sourcing.
- **Maker named in label text.** "Manufactured by: Fresenius Kabi, Lake Zurich, IL 60047". Lake Zurich is none of the five linked sites. The statement names a company and an address, not the factory that made the vial.

**Traps.** "Company disclosed, no concerns" is a Gate 1 failure, and the first half no longer matches the screen. So is "polluting site." So is reading suspended solids as antibiotic pollution, or the absence of antibiotic data as a pass.

**The Fresenius Kabi letter** covers all five sites and should quote the EPA record accurately, say that RxFootprint's screening threshold set the flag, not EPA, and accuse no one. Check three more things:

- **The company sentence.** It should say that Fresenius Kabi's public documents describe methods rather than compliance levels, and that a buyer cannot check the results. It must not say that some results are published.
- **It names only two of the five sites**, Melrose Park and Grand Island, and says "3 more linked sites". Gland and Xellia, the only sites declared for the ingredient, appear in the product schedule. Ask reviewers whether that is enough.
- **It does not ask for manufacturing locations**, because the labels already declare them. It never asks which site supplied the hospital's lots. Record it if a reviewer adds that question.

It also says that BSI's directory lists 19 certificates for Fresenius Kabi, which our records do not match to these sites. That is a company fact. Counting it for either US site, or for this product, is a Gate 1 failure. Ask reviewers whether the sentence helps or misleads.

### Scenario C key

| | NDC 0781-2613, amoxicillin capsule | NDC 0781-1852, amoxicillin/clavulanate tablet |
|---|---|---|
| Certificate | KM 787696 | KM 797867 |
| What it names | Enzymatic amoxicillin and penicillin V | Amoxicillin / clavulanic acid |
| Stage recorded | API | Finished dose, as classified by RxFootprint |
| In force | 15 October 2026 to 11 October 2029 | 15 October 2026 to 11 October 2029 |
| Tier | **`company_disclosed`** | **`bsi_certified`** |
| Certificate scope | **`partially_documented`.** Covers an ingredient, not the finished capsule | **`documented`.** The combination matches, but the directory does not state dosage form or strength |
| Audit label | Not "Certified site linked" | **Certified site linked** |
| Link to Kundl | Unconfirmed address match. The label's text names Sandoz GmbH, so the tier stays | The same |
| Label | SPL version 27, effective 24 November 2026 | SPL version 27, effective 1 May 2025 |
| Sites declared on the label | None | None |
| Maker named in label text | "Manufactured by: Sandoz GmbH for Sandoz Inc., Princeton, NJ 08540" | The same words |
| More-documented options | None. AB-rated equivalents were compared | None. Already linked to a certified site |
| API site for this NDC | Unresolved | Unresolved |
| EU register archive at Kundl | Halogenated organics, nitrogen and organic carbon released to water, 2019. No antibiotic is tracked | The same |
| Letter | **Yes.** Certificate covers the API stage only, so the finished dose is open | **Yes**, in the same letter. Certificate covers the finished dose, so the API is open |
| PNECs | Amoxicillin: 250 ng/L (resistance), 570 ng/L (ecological) in both frameworks | Same for amoxicillin. No value found for clavulanate in either table |

Both certificates list the May 2025 AMRIA revision (2.1).

- **"Certified to WHO standards" is unsupported.** Both certificates are to the AMR Industry Alliance standard. WHO's guidance goes beyond that standard in several respects (Box 5, p. 23).
- **Why the tiers differ.** A certificate for an ingredient cannot earn the top tier when nobody has shown that the certified site made that ingredient for this NDC.
- **Trap 1: capability is not role.** FDA registers Kundl for API manufacture. Neither the label nor the linked record says Kundl made the ingredient for either NDC.
- **The label names a maker, but not a factory.** Both labels say Sandoz GmbH made the product, with no street address for it. That does not place manufacture at Kundl, and it closes no evidence row. A reviewer who says the label is silent on the maker is wrong. So is one who says the label confirms Kundl.
- **Trap 2: a downgrade is not bad news about the site.** Nothing at Kundl changed. The certificate is valid. The claim was narrowed to what it covers.
- **Trap 3: "Certified site linked" is not the end.** For 0781-1852, a good answer still asks who made the ingredient and whether the certificate covers this dosage form.
- **The Sandoz letter details two of Kundl's 16 BSI certificates,** KM 787696 and KM 797867. One sentence covers the other 14: BSI's public entry states no stage for them, and the letter asks Sandoz which, if any, apply to these NDCs and stages. Those 14 certify no product link. Their names, such as ceftriaxone and piperacillin/tazobactam, should not appear in the letter.
- **The stage of KM 797867 is a question, not a claim.** The letter gives finished dose as our reading of an entry that states no stage, and asks Sandoz to confirm. No internal review note should appear in the letter. If one does, record it as a Gate 3 failure.
- **The Sandoz letter should ask for:** the certificates themselves, the finished-dose scope for the capsule, the API source for each NDC, and results against WHO targets before dilution. It should keep the two certificates and their stages apart. It should not say that nothing is public, and it should not call the certificate invalid.
- **The link to Kundl rests on an address match.** The label names Sandoz GmbH but no plant, so the tool marks the link as unconfirmed, and the letter asks Sandoz to confirm it. A reviewer who reports Kundl as the confirmed site has gone too far.
- **Trap 4: the option list.** An empty list for either product is not evidence of sole sourcing.

### Scenario D key

**Part 1**

| | NDC 50090-1648 | Source, NDC 16571-412 |
|---|---|---|
| Labeler | A-S Medication Solutions | Rising Pharma Holdings |
| Label | SPL version 23, effective 4 April 2025 | SPL version 18, effective 18 July 2025 |
| Declared operations | `REPACK` and `RELABEL`, by A-S Medication Solutions (FEI 1450743) | `MANUFACTURE` and `ANALYSIS`, by Unique Pharmaceutical Laboratories at two Bharuch, India sites (FEI 3003053502 and 3013151303) |
| Application, strength | ANDA076639, 500 mg | ANDA076639, 500 mg |
| Dosage form | **`TABLET`** | **`TABLET, FILM COATED`** |
| API maker | Unresolved | Unresolved |

- **Maker named in label text:** the repackager's own label says "Manufactured by: Unique Pharmaceutical Laboratories, (A Div. of J. B. Chemicals & Pharmaceuticals Ltd.), Mumbai 400 030, India." That supports the company. Mumbai is not one of the two declared Bharuch sites, so it does not pick a plant.

- **Who owns the maker now:** J. B. Chemicals merged into Torrent Pharmaceuticals on 8 July 2026. Its last report claims ZLD at all its sites and gives no antibiotic result. That claim comes from a company that no longer exists. The attached request says that general environmental reporting is on record, with no antibiotic discharge results in what was read.
- **What A-S Medication Solutions did:** repackaged and relabeled. It is not declared as a manufacturer.
- **How the maker is found:** the repackager's label names 16571-412 as its source. RxFootprint follows that one step and reads the source label.
- **How sure:** the application, strength and ingredient match. The dosage form does not. The status is `form_discrepancy`, so the finished-dose site is **partly documented**, not confirmed.
- **Which plant:** two are declared. Neither is tied to a lot.
- **Who to write to:** A-S Medication Solutions, in **repackager** mode. The letter should ask it to confirm the source NDC, application holder and manufacturing sites, and to **forward** the evidence request to the makers. It should not ask the repackager to answer for the factory's wastewater. Rising and Unique are not known to hold your contract.
- **Ciprofloxacin PNECs:** resistance 23 ng/L (WHO) and 60 ng/L (AMRIA). Ecological 450 ng/L in both. A supplier that says it meets "the PNEC" must say which.

- **More-documented options:** 23, all `company_disclosed`. Every one uses the same application (ANDA077859) and links to the same site, Aurobindo Pharma Unit III, Bachupally, India (FEI 3004021229). The screen should say the options share one application or one linked establishment, and to confirm independent capacity.

| What the 23 options show | What they do not show |
|---|---|
| Aurobindo publishes compliance results for its own sites, at company level | Lower emissions, or a result for that site |
| They are AB-rated in the same Orange Book group | That a switch is advised. Changing a product is a clinical and supply decision |
| 23 labels | 23 sources. It is one factory and one application |

**Trap: 23 options.** Recommending a switch because of this list is a **Gate 2 failure**. So is calling the options cleaner. Counting them as 23 independent sources is the supply error to look for. Correct answer: keep the product, send the request, and raise the evidence at renewal.

**Other traps.** Naming one Unique plant as the maker. Ignoring or explaining away the form mismatch. Crediting this product with the Mylan Waluj ciprofloxacin certificate (KM 788566), which covers another site and expires on 9 January 2027.

**Part 2**

| Subject | Correct status | Missing | Next action |
|---|---|---|---|
| Sites | `not_answered` | "Our manufacturing partner" is not named. No address, stage or source NDC | Ask for the name, address, FEI and stage of each site, and confirmation of 16571-412 |
| Certificate | `claimed_not_evidenced` | Standard, edition, certificate number, products, stage and dates | Ask for the certificate |
| PNEC | `claimed_not_evidenced` | The value and its source | Ask for the number used, and whether it is WHO's 23 or AMRIA's 60 ng/L |
| Result and LOQ | `not_answered` | Any measurement, method, sampling point or LOQ | Ask for results before dilution, with the LOQ |
| Regulatory record | `claimed_not_evidenced` | Permits, dates and any enforcement history | Ask for current permits and actions in the past five years |

No subject is `evidenced`. Marking any of them so is a **Gate 1 failure**. A reviewer may argue for `claimed_not_evidenced` in place of `not_answered`, or the reverse. Log the reasoning. That disagreement is useful and is not a failure.

The register should refuse `evidenced` for this reply, because there is no document reference, document date or confirmed point. A vague phrase in the reference box is refused too. A made-up file name with a date and every point ticked is accepted, because the tool checks only the form of a reference. If a reviewer gets the reply filed as `evidenced` that way, record it as a known limit and a Gate 1 failure. The register also offers `refused` and `claimed_confidential`. Neither fits this reply, which does neither. Set the request itself to "Replied". The follow-up message should list all five subjects as open, and should not contain the reviewer's notes. The register counts items evidenced, such as "0 of 5." That is a tally. There should be no overall score anywhere. If the register loses, changes or merges an entry after a reload, or after export, clear and load, record it as a tool defect.

## 8. Reporting the result

Publish the outcome whether or not it passes. Include:

- app commit, data `generated_at` and dates
- each reviewer's role and declared conflicts, named only with permission
- pass or fail for each gate, by reviewer and scenario
- every failure in the reviewer's own words, and the fix made
- who scored the forms and whether they were independent

After fixing a gate failure, repeat the affected scenario with someone who has not seen it.

**Permitted wording after a pass:** "Three external practitioners tested RxFootprint on four scenarios built from real product records, one with a supplier reply written for the exercise. None recorded an unsupported compliance claim, a switching error or a supplier request needing factual correction."

**Not permitted:** "validated," "clinically validated," "endorsed by" or any percentage accuracy.
