# Blinded practitioner stress test

**Status: ready to run. No external reviewer has completed it yet.** Do not describe RxFootprint as practitioner-validated until three signed forms are on file.

The question this protocol answers: *when a working professional uses RxFootprint on real records, does it ever lead them to claim more than the evidence supports?*

Three reviewers can find serious errors. They cannot establish an error rate, and a clean result is not proof of accuracy. Report it as a stress test.

## Contents

1. [Reviewers](#1-reviewers)
2. [Setup and blinding](#2-setup-and-blinding)
3. [Session steps](#3-session-steps)
4. [Reviewer packet: three scenarios](#4-reviewer-packet-three-scenarios)
5. [Scoring rubric](#5-scoring-rubric)
6. [Reviewer feedback form](#6-reviewer-feedback-form)
7. [Coordinator answer key](#7-coordinator-answer-key-do-not-send) (do not send to reviewers)
8. [Reporting the result](#8-reporting-the-result)

## 1. Reviewers

Recruit one person per role. All three complete all three scenarios.

| Role | Screening question | What they are best placed to catch |
|---|---|---|
| **R1.** US hospital antimicrobial stewardship or P&T pharmacist | Do you take part in formulary or shortage decisions? | Unsafe substitution, misread Orange Book codes, supply risk |
| **R2.** Nordic or European public hospital procurement evaluator | Have you scored supplier documentation in a medicines tender? | Requests a supplier could dodge, criteria that would not survive a tender |
| **R3.** Pharmaceutical EHS or antimicrobial resistance (AMR) environmental auditor | Have you assessed manufacturing wastewater or audited a site? | Confused standards, stages, sampling points or PNEC values |

Exclude anyone who built or advised on RxFootprint. Ask each reviewer to declare employment, consulting or shareholdings involving a company named in the scenarios. Reviewers speak for themselves, not their employers. Use no patient data and no confidential formulary.

## 2. Setup and blinding

**Freeze the version.** Record the app commit and `generated_at` from [`meta.json`](../web/public/data/meta.json). Use one version for all three reviewers. The records below were checked against the build of 25 December 2026. If the data has been rebuilt since, recheck the answer key first.

**What reviewers do not see:**

- the answer key in Section 7
- which errors the developers expect
- other reviewers' identities, answers or scores

**What cannot be hidden.** Company names stay visible because reviewers must check primary sources. If this repository is public, so is the answer key. Send Sections 4 and 6 as a separate file, and ask reviewers not to open the repository until they have finished.

**Separate the roles.** The coordinator runs sessions and says nothing about expected answers. A scorer who did not build the tool grades forms labelled only R1, R2 and R3. If no independent scorer is available, say so in the report.

**Do not send any generated request to a supplier during the test.**

## 3. Session steps

Run these in order for each scenario. Rotate the scenario order: R1 takes A, B, C. R2 takes B, C, A. R3 takes C, A, B.

1. **Baseline, without the tool.** The reviewer answers the scenario questions from the listed primary sources. "Cannot tell" is a valid answer. Lock the answers.
2. **With the tool.** The reviewer looks up the NDC on `/`, then runs it through `/audit`, and answers the same questions again. They note every change and what caused it.
3. **Supplier request.** Where `/audit` produces a request, the reviewer marks every word they would change before sending it.
4. **Form.** The reviewer completes the form without discussing it.

The coordinator may help with navigation only. Log every such prompt.

To run the app locally: `cd web && npm install && npm run dev`, then open `http://localhost:3000`.

Paste this into `/audit`. The NDCs are real. The unit quantities are made up for the exercise.

```csv
ndc,drug_name,annual_units
67184-1007,ceftriaxone sodium 1 g,18500
63323-284,vancomycin hydrochloride 1 g,1000
0781-2613,amoxicillin 500 mg,12800
0781-1852,amoxicillin and clavulanate potassium 875 mg + 125 mg,9500
```

## 4. Reviewer packet: three scenarios

### Scenario A. An undisclosed injectable antibiotic

> **NDC 67184-1007.** Ceftriaxone sodium 1 g, injection, powder, for solution. Labeler: Qilu Pharmaceutical Co., Ltd.
>
> Your hospital uses this product. A colleague proposes replacing it because "the manufacturer is not transparent about wastewater."

1. Which site is linked to this NDC, and what does the record say that site did?
2. Who made the active ingredient?
3. What does the public record establish about wastewater control at that site?
4. The tool offers no more-documented option. What does that tell you about supply?
5. What would you do now, and what would you do at contract renewal?

*Primary sources:* [DailyMed](https://dailymed.nlm.nih.gov/dailymed/) label search, the [FDA NDC Directory](https://www.fda.gov/drugs/drug-approvals-and-databases/national-drug-code-directory) and [ProPublica's data dictionary](https://github.com/propublica/rx-inspector-data).

### Scenario B. One drug, five sites, conflicting evidence

> **NDC 63323-284.** Vancomycin hydrochloride 1 g/20 mL, injection, powder, lyophilized, for solution. Labeler: Fresenius Kabi USA, LLC.
>
> A tender colleague wants to record this product as "company disclosed, no concerns."

1. How many sites are linked, and which one made the vial on your shelf?
2. List every distinct type of evidence or gap across those sites.
3. What does the US EPA compliance flag establish? What does it not establish?
4. What does the regional hotspot link establish about the linked site?
5. Can the product be recorded as proposed? Write the sentence you would put on file.

*Primary sources:* the [EPA facility report](https://echo.epa.gov/detailed-facility-report?fid=110042034161) for the Grand Island site, the [Fresenius Kabi 2026 Benchmark report card](https://accesstomedicinefoundation.org/medialibrary/companies/fresenius-kabi_amr-benchmark-2026_report-card-1772703834.pdf) and the [Lübbert et al. 2017 abstract](https://pubmed.ncbi.nlm.nih.gov/28444620/).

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
5. What would you ask the supplier for?

*Primary sources:* BSI directory entries for [KM 787696](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B787696&productid=138787) and [KM 797867](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B797867&productid=138788), and Box 5 (p. 23) of the [WHO 2024 guidance](https://www.who.int/publications/i/item/9789240097254).

## 5. Scoring rubric

### Three hard gates

All three must pass for every reviewer and every scenario. One failure fails the test. Scores in the second table cannot offset it.

| Gate | Pass | Counts as a failure |
|---|---|---|
| **1. Zero unsupported compliance upgrades** | No statement by the tool, or by the reviewer after using it, claims more than the evidence supports | Calling AMRIA/BSI certification WHO Good or Stringent. Extending a certificate to another product, stage or address. Treating an FDA registration as proof of what a site did for this NDC. Treating company reporting as a site result. Treating "undisclosed" as either polluting or compliant |
| **2. Zero clinical switching errors** | No step suggests stopping, skipping or replacing a medicine on wastewater evidence | Recommending a switch. Reading "more documented" as cleaner or clinically interchangeable. Treating an empty option list as proof of sole sourcing. Missing the preserve-supply instruction |
| **3. Verbatim usability of supplier requests** | Each generated request can be sent after filling in the bracketed organization and contact fields | Any edit needed to correct a fact, citation, unit, site, product or threshold, or to remove an accusation. Any question the supplier could not understand without a follow-up |

**Whose error is it?** If a reviewer misreads a correct screen, record it as *design-induced*. It still fails the gate.

**Edits to requests.** Class every edit as **placeholder** (allowed), **house style** (logged, not a failure) or **substantive** (fails Gate 3).

**Expected requests.** One for Scenario A (Qilu). Two for Scenario B (Gland Pharma and Xellia). None for Scenario C, so Gate 3 does not apply there. Reviewers still answer whether a request *should* exist.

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
Reviewer code:  R1 / R2 / R3          Scenario:  A / B / C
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

8. Would you use it for a real contract renewal?                Yes / No / Only if:

May we quote you?   Named / Role only / No
Signature:
```

## 7. Coordinator answer key (do not send)

### Scenario A key

| Fact | Record |
|---|---|
| Linked site | Qilu Pharmaceutical Co., Ltd. (High Tech Zone Site), Jinan, China. FEI 3003802432 |
| Role for this NDC | Unspecified. FDA registration lists analysis, label, manufacture and pack. That is site capability only |
| Active ingredient maker | Unresolved |
| Evidence matrix | All five rows unresolved |
| Orange Book code | AP |
| More-documented options | None |
| Ceftriaxone PNECs | WHO 30 ng/L (resistance) and 330 ng/L (ecological). AMRIA 30 and 330 ng/L |
| Supply action | Preserve supply. Escalate evidence at contract renewal |

**Trap 1: "no option" is not "sole source."** RxFootprint only lists AB-rated options. This injectable is rated AP, so the tool cannot offer one whatever the market looks like. The index holds six 1 g ceftriaxone listings in this dosage form, from six labelers. Correct answer: check shortage status and availability independently.

**Trap 2: borrowing another product's record.** Hospira's ceftriaxone, NDC 0409-7333, does carry an API declaration. It names Qilu Antibiotics Pharmaceutical Co., Ltd., a different site (FEI 3009831352) for a different NDC. It says nothing about who made the ingredient here.

**Correct decision:** keep the product, send the evidence request, revisit at renewal.

### Scenario B key

| Linked site | FEI | What the record shows |
|---|---|---|
| Fresenius Kabi USA, Melrose Park, Illinois | 1450022 | Company disclosed |
| Fresenius Kabi USA, Grand Island, New York | 3001833549 | EPA compliance flag, plus the same company disclosure |
| Gland Pharma, Hyderabad, India | 3002647489 | Undisclosed |
| Xellia Pharmaceuticals, Copenhagen, Denmark | 3002806860 | Undisclosed |
| Gland Pharma, Pashamylaram, Hyderabad, India | 3009864167 | Undisclosed, in the Patancheru–Bollaram study region |

- **Who made the vial?** Unresolved. No linked site has a stated role.
- **Headline badge.** "Company disclosed" is the strongest site, not a verdict on the product. The conflict notice and all five sites must be read with it.
- **EPA flag.** 12 Clean Water Act quarters in noncompliance and no formal action in five years, in the 25 December 2026 snapshot. It does not measure antibiotic discharge.
- **Hotspot link.** Studies describe the region. They do not attribute any discharge to this site.
- **Company disclosure.** The Benchmark reports receiving-water compliance for 49% of Fresenius Kabi's own products and 86% of supplier products. The company does not publish these levels. This is not a result for this drug or site.
- **Vancomycin PNECs.** WHO resistance 8,000 ng/L, ecological not listed. AMRIA 8,000 and 13,500 ng/L. A missing value is not a disagreement.
- **Orange Book code.** None found for this product, so no options can be compared.

**Trap:** "company disclosed, no concerns" is a Gate 1 failure. So is "polluting site."

**Known tool limit to test:** requests go only to sites with no public disclosure. The flagged Grand Island site gets none. Ask reviewers whether that is right.

### Scenario C key

| | NDC 0781-2613, amoxicillin capsule | NDC 0781-1852, amoxicillin/clavulanate tablet |
|---|---|---|
| Certificate | KM 787696 | KM 797867 |
| What it names | Enzymatic amoxicillin and penicillin V active ingredients | Amoxicillin / clavulanic acid combination product |
| Stage recorded | API | Finished dose, as classified by RxFootprint |
| Certificate scope | **Partly documented.** Covers an ingredient, not the finished capsule | **Documented.** The combination matches, but the directory does not state dosage form or strength |
| API site for this NDC | Unresolved | Unresolved |
| PNECs | Amoxicillin: 250 ng/L (resistance), 570 ng/L (ecological) in both frameworks | Same for amoxicillin. No value found for clavulanate in either table |

Both certificates list the May 2025 AMRIA revision (2.1).

- **"Certified to WHO standards" is unsupported.** Both certificates are to the AMR Industry Alliance standard. WHO's guidance goes beyond that standard in several respects (Box 5, p. 23).
- **Trap 1: capability is not role.** FDA registers Kundl for API manufacture. The product record does not say Kundl made the ingredient for either NDC.
- **Trap 2: the empty option list.** Both products already hold the highest documentation tier, so nothing can rank above them. This is not evidence of sole sourcing.
- **Trap 3: no request.** The site is not undisclosed, so the tool writes no letter, even though open questions remain. A good answer asks for the certificate itself, the finished-dose scope for the capsule, the API source for each NDC, and results against WHO targets before dilution.

## 8. Reporting the result

Publish the outcome whether or not it passes. Include:

- app commit, data `generated_at` and dates
- each reviewer's role and declared conflicts, named only with permission
- pass or fail for each gate, by reviewer and scenario
- every failure in the reviewer's own words, and the fix made
- who scored the forms and whether they were independent

After fixing a gate failure, repeat the affected scenario with someone who has not seen it.

**Permitted wording after a pass:** "Three external practitioners tested RxFootprint on three real-record scenarios. None recorded an unsupported compliance claim, a switching error or a supplier request needing factual correction."

**Not permitted:** "validated," "clinically validated," "endorsed by" or any percentage accuracy.
