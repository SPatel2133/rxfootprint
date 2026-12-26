# Methodology and primary sources

RxFootprint follows one chain of evidence for each US drug product code:

**product label → declared operation → establishment → certificate or regulatory record → what is still left to ask the supplier.**

It reports what each record establishes and what it leaves open. It holds no antibiotic discharge measurements for any factory, and it does not score pollution.

**Data snapshot:** sources retrieved 25 and 26 December 2026. [`meta.json`](../web/public/data/meta.json) is the authority on counts, and holds SHA-256 values for the bulk downloads. If a number here disagrees with it, trust `meta.json`. Sections 1 to 12 describe the US data, unchanged since version 6.0.0. [Section 13](#13-canada-methodology-and-sources) covers Canada, added in version 6.1.0. How well the data repeats its sources is tested in the [accuracy audit](accuracy-audit.md). Build rules are in the [pipeline README](../pipeline/README.md).

## Contents

1. [Evidence and attribution rules](#1-evidence-and-attribution-rules)
2. [Certification is not WHO compliance](#2-certification-is-not-who-compliance)
3. [Two PNEC frameworks](#3-two-pnec-frameworks)
4. [Procurement basis, letters and follow-up](#4-procurement-basis-letters-and-follow-up)
5. [More-documented options and continuity of supply](#5-more-documented-options-and-continuity-of-supply)
6. [EPA discharge monitoring records](#6-epa-discharge-monitoring-records)
7. [Company and regional evidence](#7-company-and-regional-evidence)
8. [Sources left out on purpose](#8-sources-left-out-on-purpose)
9. [Known limits and licensing](#9-known-limits-and-licensing)
10. [Primary sources](#10-primary-sources)
11. [Indian pollution board orders](#11-indian-pollution-board-orders)
12. [Medicaid volume](#12-medicaid-volume)
13. [Canada methodology and sources](#13-canada-methodology-and-sources)

## 1. Evidence and attribution rules

### What a record can and cannot show

| Record | Establishes | Does not establish |
|---|---|---|
| DailyMed label operation | The labeler declared that this establishment performs this operation for this product code | Which site made a given bottle or lot, or that FDA approved the site |
| Maker named in label text | What the label's own sentence says | An FDA establishment record, or which factory made the product |
| ProPublica `api_mfr = TRUE` | The labeler indicated this site made only the active ingredient (API) for this NDC | The finished-dose site |
| ProPublica link with blank `api_mfr` | The site is linked to the NDC | What the site did. We show "unspecified" |
| FDA DECRS `OPERATIONS` | What the establishment is registered to do | What it did for any NDC |
| BSI certificate | The named product was certified at the named site to the AMRIA standard | Other products, stages or addresses, or any WHO level |
| Company report | What the company says across its operations | A result for one site or product |
| EPA ECHO match | US compliance history for a matched facility | Antibiotic discharge |
| EPA discharge report | Whether a permitted parameter, such as suspended solids, exceeded its limit | Antibiotic concentrations, which the permits we reviewed do not cover |
| Indian pollution board order | That a regulator charged a named unit over its permit conditions | Any antibiotic concentration |
| CMS Medicaid volume | National outpatient prescriptions and pre-rebate spend for an NDC | Hospital use, or anything about a site |
| Regional study | Concentrations measured in an area at a time | Which factory was responsible |
| No record found | A gap in the public evidence | Pollution or compliance |

### Three kinds of site evidence stay separate

| Evidence | Tied to this product? | Date |
|---|---|---|
| **Label declaration** (DailyMed) | Yes. The label ties each operation to a product code | The label's own version and effective date |
| **Historical link** (ProPublica) | Yes, but the role is usually blank | File last updated November 2025 |
| **Registered capability** (FDA DECRS) | No. It covers the whole site | Current registration |

A site registered for API manufacture may have made only the tablets for a given NDC, or neither. A capability is never shown as a product role.

> **Correction.** Earlier versions of this page said no source states the finished-dose site for a specific NDC. That was wrong. Many DailyMed labels do. We had not read them.

### What DailyMed labels declare

Drug labels are published as Structured Product Labeling (SPL) XML. Many list establishments and, for each one, the operations it performs on named product codes. We fetch them by label set identifier (`SETID`), using DailyMed's documented endpoint:

`https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml`

An SPL *document* ID does not work there. Operations are read by FDA's exact codes:

| Code | FDA operation | Read as |
|---|---|---|
| `C82401` | API manufacture | Active ingredient |
| `C43360` | Manufacture | Finished-dose manufacture, when declared for the finished product. FDA's own term is broader, so we keep it visible |
| `C101510` | FDF manufacture | Finished-dose manufacture |
| `C73606` | Repack | Not manufacture |
| `C73607` | Relabel | Not manufacture |

Packing (`C84731`), labeling (`C84732`), sterilizing (`C84382`), particle size reduction (`C84386`) and analysis (`C25391`) also appear on labels. They do not identify a maker.

**Matching rule.** An operation counts only for the establishment and product code it is attached to in the XML. One label can cover several products, so joining every site to every product would invent evidence.

*Example.* The [label for cefixime 68180-405](https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/6d68dbd9-7d75-4ff1-91db-79ff8ae879ec.xml) declares one Lupin site for API manufacture, manufacture and packing.

**A label is not a batch record.** It lists the establishments declared for a product. It does not say which one made your bottle or lot. When a label lists two manufacturing sites, the site behind your lot is still unconfirmed. Nor does listing mean approval: under [21 CFR 207.77](https://www.law.cornell.edu/cfr/text/21/207.77), registration and listing do not denote FDA approval of an establishment.

**A missing declaration proves nothing.** Registrants must tell FDA the name and operation of every establishment involved in manufacturing ([21 CFR 207.49(a)(12)](https://www.law.cornell.edu/cfr/text/21/207.49)). FDA generally does not publish that item unless it is already public ([21 CFR 207.81(b)(3)](https://www.law.cornell.edu/cfr/text/21/207.81)). So a label can be complete and still declare no establishment.

The current Sandoz labels for 0781-2613 and 0781-1852 are examples. Neither declares an establishment or an operation. Both do name a maker in their text: "Manufactured by: Sandoz GmbH for Sandoz Inc., Princeton, NJ 08540". That gives no street address for Sandoz GmbH, so it does not say which factory.

> **Correction.** Earlier versions of this page said these two labels "name no site" and stopped there. They name the manufacturer in prose. We had read only the coded establishment data.

**One NDC can have several labels.** Hospira's ceftriaxone, 0409-7333, has two label sets for different packages:

| Label set | Version, effective date | Packages | Declares |
|---|---|---|---|
| [`9d1f630b…`](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=9d1f630b-e759-4395-9d01-ddc90e4fea75) | 20, 9 March 2022 | -31, -49 | API manufacture by Qilu Antibiotics |
| [`128bb292…`](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=128bb292-d174-4769-b3e6-9f16617f31e3) | 21, 22 January 2026 | -04, -11 | No operations |

The higher number does not replace the other label. Both are kept.

### Following a repackager's label to its source

A repackager's label often names only the repackager. Some also name the product they started from (`asEquivalentEntity` in the XML). We follow that pointer **once**, to the source product's own label, and never further. The source's declarations are shown as the source's, never as the repackager's.

We compare the two products before using the source's declarations:

| Comparison | Result |
|---|---|
| Application, ingredients, strength, route and dosage form all match | Source declarations are used |
| Only the dosage form differs | Source declarations are shown with a warning, as partly documented at most |
| Application, ingredients, strength or route differ or are missing | Source declarations are not used |
| The pointer or the source label is missing, or there is more than one | Source declarations are not used |

*Example.* 50090-1648 is ciprofloxacin 500 mg from A-S Medication Solutions.

| | 50090-1648 | Source, 16571-412 |
|---|---|---|
| Labeler | A-S Medication Solutions | Rising Pharma Holdings |
| Declared operations | Repack, relabel | Manufacture and analysis, at two Unique Pharmaceutical Laboratories sites |
| Application | ANDA076639 | ANDA076639 |
| Dosage form | `TABLET` | `TABLET, FILM COATED` |

The dosage forms differ, so the link is marked as a form discrepancy. The supplier has to explain it.

**Coverage is nearly complete for antibiotics.** We read 3,561 label sets. They cover **4,437 of the 4,471 indexed antibiotics (99.2%)**. The other **34 have not been checked**. Among the 4,437 that have:

| `spl_status` | Antibiotic NDCs | Meaning |
|---|---:|---|
| `direct_declared` | 1,478 | The label declares operations for this product |
| `source_linked` | 1,167 | A repackager's label leads to a source label that declares them |
| `repack_only` | 570 | Only repacking or relabeling is declared, and no usable source declaration was found |
| `no_operations` | 1,222 | We read the label. It declares nothing |

`not_fetched` means we have not looked. It does not mean the label is silent. Totals are under `spl_coverage` in `meta.json`.

**Version 6 lists every active antibiotic in FDA's directory.** That added products that no source ties to a site: **1,168** have `site_link_status: unlinked_fda_listed`. The other 3,303 are linked. The share with no named API maker, **96.5%** (3,187 of 3,303), counts linked antibiotics only.

**A build can read fewer labels.** Each run has a four-minute download budget, and labels linked to a certified site, an EPA flag, a historical API link or many sites are fetched first. Running the build again resumes where it stopped.

**Labels also added 398 links, at 139 sites.** For example, the label of 67184-1007 declares finished-dose manufacture at Qilu Antibiotics, a site missing from ProPublica's links for that product. A label adds a site when all of these hold:

- the product's *own* label declares API manufacture, manufacture or finished-dose manufacture there
- the establishment's DUNS number matches exactly one FDA registration
- the historical data does not already have the link

No certificate is needed. Up to version 5 one was, and that rule is gone. A repackager's source label never adds a link in the main dataset, and neither does packing, labeling, testing, milling or sterilizing. These links carry `source_id: dailymed_spl`.

### Makers named in label text

Many labels print a sentence such as "Manufactured by: Lupin Limited, Goa 403722, India". We keep it in `label_prose_maker`, with its role, label section and any country named. It covers 3,785 indexed antibiotics, 953 of them with no linked site.

| Rule | Detail |
|---|---|
| Which statement wins | "Manufactured by", then "Manufactured for", then "Distributed by" |
| When it is null | No company is named, only a repackager is named, or two unrelated makers are named |
| Country | Taken only from the statement. A distributor's address never sets it |
| What it can change | Nothing. It never adds a link, sets a tier, earns certificate credit or closes a gap |

The app marks it as an unverified statement. Against one person's reading of 100 labels, it was right on 80 of 81 after one fix (98.8%, 95% interval 93.3 to 99.8%). See the [audit](accuracy-audit.md#3-maker-statements-in-label-text).

### The historical ProPublica role field

In ProPublica's file, `api_mfr` is positive on **1,065 rows covering 891 NDCs**. With API sites declared on labels added, the dataset names an API site on 1,134 links covering 939 NDCs, 81 of them indexed antibiotics. The field is kept as a second, dated source of ingredient-maker evidence. If neither the label nor `api_mfr` names an API site, the API site is unresolved.

### Conflicting evidence stays visible

A product can link to several sites, and no public record says which one made a given package. The headline tier shows the *strongest* linked site. Six independent flags sit beside it: certified, company disclosed, undisclosed, EPA flag, hotspot context and conflicting evidence.

"Conflicting" means a certificate or public company report coexists with an EPA flag or a hotspot location. This applies to **234** indexed products. Of those, 51 link to more than one site.

*Example.* NDC 63323-284 (vancomycin 1 g) links to five sites. Together they carry a company disclosure, an EPA flag, three undisclosed records and a regional hotspot link. No single badge describes that.

### The five-row evidence matrix

Each product is checked on API site, finished-dose site, certificate scope, company reporting and regulatory record. The questions are adapted from WHO's example audit checklist (Annex 6, Table A6.1, pp. 78–79). WHO's checklist supports site audits. Ours covers public records only and is not an audit.

## 2. Certification is not WHO compliance

BSI certifies sites against the AMR Industry Alliance (AMRIA) Antibiotic Manufacturing Standard. WHO's September 2024 guidance sets two separate levels, Good and Stringent.

WHO says the two frameworks have many similarities, and that the PNECs applied are identical for nearly all antibiotics (Box 5, p. 23). It also lists where its guidance goes further:

- two assessment levels, with a strong emphasis on public transparency
- limits on when mass balance can be used
- a better account of peak emissions
- chemical analysis to take credit for removal during treatment
- fixed rather than site-specific dilution factors
- resistance risk assessed in wastewater *before* dilution (Stringent only)
- rules for discharge to land, solid waste and resistant bacteria

An AMRIA certificate, including edition 2.1, therefore does not establish WHO Good or Stringent. WHO also requires *every* facility from API synthesis or fermentation to primary packaging to meet a level before the final product can claim it (p. 21).

### What WHO's levels require for liquid effluent

From Table 2 (p. 22). EC is the estimated effluent concentration, by mass balance (ECM) or chemical analysis (ECA).

| | Good | Stringent |
|---|---|---|
| Resistance test | EC/10 < PNECres | ECA < PNECres, undiluted |
| Ecological test | EC/10 < PNECeco | ECA/10 < PNECeco |
| Method | Mass balance allowed for formulation, and for chemical synthesis under conditions. Chemical analysis for fermentation and discharge to land | Chemical analysis for all processes |

The dilution factor of 10 is for inland water. WHO uses 100 for the sea.

### How certificate credit is decided

A certificate counts for a product only when **all** of these agree:

- the named production address, not just the FDA establishment number
- the full set of active ingredients, including the salt or ester where the certificate names one
- the manufacturing stage: ingredient or finished dose
- dosage form and sterility, where the certificate states them (`dosage_form_scope`)
- dates: in force on the build date, between `effective_date` and `valid_until`
- for every certificate added after the first review, a label that declares finished-dose manufacture at that site, read directly or through a verified source label. An API certificate needs a declared API role there

**The v3 re-audit.** Version 2 gave the top tier (`bsi_certified`) to 32 oral amoxicillin and penicillin V product links on the strength of KM 787696. That certificate covers the *ingredient*. No public record says Kundl supplied the ingredient for any of those products, so the credit went too far. Version 3 removes it:

| | Version 2 | Version 3 |
|---|---|---|
| Tier | `bsi_certified` | `company_disclosed` |
| `certificate_scope` | `partially_documented` | `partially_documented` |
| `bsi_certified` | true | false |

The certificate stays visible as context about the site. The rule: an API-stage certificate cannot earn the top tier while `api_identity` is unresolved.

**Records that must never match.** These are tested:

| Certificate | What it names | Must not credit |
|---|---|---|
| [KM 797870](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM+797870&productid=138798), Kundl | Sterile products, including sterile amoxicillin *sodium* | Oral amoxicillin capsules, tablets or suspensions |
| [KM 844306](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844306&productid=165322), Qilu Antibiotics, Jinan | Ceftriaxone sodium for injection | 0409-7333, where Qilu Antibiotics is declared only as the API maker. It does credit 67184-1007, whose label declares finished-dose manufacture there |

### BSI's directory and our reviewed set

BSI's public directory lists 157 certificates under the AMRIA standard. We hold **56 of them, at 15 sites linked to a US product**. That is the *reviewed BSI set*. Another 13 are near misses: the certificate and the FDA registration look alike but differ in address or scope, so they are not matched. The remaining 88 are at sites we link to no US product.

The app therefore says **"not in our reviewed BSI set,"** and never "not certified."

**Company counts are separate.** `companies.json` carries `bsi_company_certificate_count`, the certificates BSI lists for a company or its subsidiaries anywhere in the world. The leaderboard shows it beside the count of US-linked sites. GSK, for example, has 43 certificates worldwide and none at a site we link to it. A company count never credits a site or a product, and never lowers the gap percentage.

### Certificates reviewed for version 4

The eleven below were checked one by one on BSI's certificate pages. Version 5 added 45 more, and version 6 none. They are in `factories.json`, under `bsi_amr.certificates`, with the same fields.

| Certificate | Site | Named scope | AMRIA edition | In force | Product credit |
|---|---|---|---|---|---|
| KM 787696 | Sandoz, Kundl, Austria | Enzymatic amoxicillin and penicillin V | May 2025 (2.1) | 15 Oct 2026 to 11 Oct 2029 | None at the top tier. Partial context on 32 links |
| KM 797867 | Sandoz, Kundl, Austria | Amoxicillin / clavulanic acid | May 2025 (2.1) | 15 Oct 2026 to 11 Oct 2029 | 24 links |
| KM 844306 | Qilu Antibiotics, Jinan, China | Ceftriaxone sodium for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 13 links |
| KM 844304 | Qilu Antibiotics, Jinan, China | Cefazolin sodium for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 9 links |
| KM 844307 | Qilu Antibiotics, Jinan, China | Cefepime hydrochloride for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 6 links |
| KM 810318 | Qilu Antibiotics, Jinan, China | Meropenem for injection | May 2025 (2.1) | 11 Aug 2026 to 26 Mar 2028 | 4 links |
| KM 844308 | Qilu Antibiotics, Jinan, China | Ceftazidime for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | None. No indexed product matched |
| KM 810319 | Qilu Antibiotics, Jinan, China | Cefoperazone sodium, *ingredient only* | May 2025 (2.1) | 11 Aug 2026 to 26 Mar 2028 | None. No indexed product matched |
| KM 788566 | Mylan H-12 & H-13, Waluj, India | Ciprofloxacin hydrochloride tablets, all doses | May 2025 (2.1) | 18 Jun 2025 to 9 Jan 2027 | None. No indexed product matched |
| KM 814095 | Mylan H-12 & H-13, Waluj, India | Pretomanid tablets, all doses | May 2025 (2.1) | 12 Nov 2025 to 9 Jan 2027 | None. No indexed product matched |
| KM 828850 | Fresenius Kabi, Graz, Austria | Amikacin sulfate | June 2022, amended September 2022 | 15 Jul 2025 to 14 Jul 2028 | None. Address unresolved |

Dates are from BSI's certificate pages on 25 December 2026.

**In version 6, 80 products earn the top tier: 34 at Qilu Antibiotics, 24 at Sandoz, 14 at ACS Dobfar and 8 at Pfizer Ireland.** The Pfizer credit is for azithromycin made as an ingredient (KM 782472), where the product's label declares API manufacture at that site. Most of the 56 certificates credit no indexed product. Neither Mylan certificate in the table does. A link means the certificate's product, stage and site match the record. It does not mean the site made a given vial.

### When a certificate runs out

Each certificate carries a `lifecycle_status` and `days_until_expiry`:

| Status | Rule |
|---|---|
| `active` | More than 30 days left |
| `expiring_soon` | 30 days or fewer left, including the last day |
| `expired` | Past `valid_until` |

The browser checks the date again on the day you look, so a warning does not wait for a new build. It appears in the drug view, the audit, the P&T brief and the supplier letter, which asks whether the certificate was renewed.

- **KM 788566 and KM 814095 both expire on 9 January 2027.** They are `expiring_soon` in this build, with about two weeks left.
- The warning belongs to the *site*. All 11 indexed products linked to that Mylan site are atorvastatin or metoprolol, which neither certificate covers, so no product's tier depends on these two.
- **A tier changes only when the data is rebuilt.** If a crediting certificate lapses between builds, the page shows the warning beside the old tier. The first crediting certificate to expire is KM 782472, on 4 February 2028. KM 810318 follows on 26 March 2028.
- `expired` means we have no newer date on file. It does not mean the certificate was withdrawn.

- **KM 797867.** The directory does not state dosage form or strength. RxFootprint classifies the combination as finished dose. That is our classification. It does not show that Kundl made the API. One product, 0781-1943, lost the credit it had in version 2: its extended-release tablet also contains amoxicillin *sodium*, a salt the certificate does not name.
- **KM 828850.** One FDA registration covers both Graz and Werndorf. BSI lists only Hafnerstrasse 36, Graz. The FEI cannot separate them, so no product is credited. The finished-dose stage is also provisional.

**The reviewed set is not a full list of certified sites.** Each certificate needs its own check of address, stage, salt and form, so a site is added by hand and never automatically. A certificate held under an unrelated company name would also be missed. The Benchmark reports a certificate for bedaquiline at Johnson & Johnson's Geel site, which we do not hold.

## 3. Two PNEC frameworks

A predicted no-effect concentration (PNEC) is a target below which harm is not expected. It is not a measurement. Both frameworks publish one value for resistance selection and one for ecological effects.

| | Resistance | Ecological | Source |
|---|---|---|---|
| WHO 2024 | `PNECres` | `PNECeco` | Annex 1, Table A1.1 (from p. 56) |
| AMRIA | `PNEC-MIC` | `PNEC-ENV` | Table 1 |

**How the tables were merged.** Published µg/L values are converted to ng/L with exact decimal arithmetic. WHO contributes 125 entries and AMRIA 126. The union has 134. A dash stays "not listed." One WHO entry, framycetin, has no value for either endpoint.

**Defaults.** Where no resistance value exists, both WHO (Box 3, p. 16) and AMRIA use 50 ng/L. For a missing ecological value, WHO uses the resistance PNEC if there is one, otherwise 50 ng/L (Box 4, p. 16). RxFootprint shows the missing value and labels any default.

**Edition date.** AMRIA's PDF sits at a February 2026 web address and is named "AMRIA-Feb-2026." The document itself is newer: every page reads "Revision Date: 16-June-2026." We use the 16 June 2026 revision. Where the app or data says "Feb 2026," it means the file name. Cite the revision date with the link.

### Example 1. Ciprofloxacin: the frameworks disagree

| | WHO 2024 | AMRIA |
|---|---:|---:|
| Resistance | **23 ng/L** | **60 ng/L** |
| Ecological | 450 ng/L | 450 ng/L |

Take a hypothetical effluent of 40 ng/L, measured by a method sensitive enough to count:

- It is below AMRIA's 60 ng/L with no dilution at all.
- It passes WHO Good for inland water, because 40/10 = 4 ng/L is below 23.
- It **fails** WHO Stringent, because 40 ng/L undiluted is not below 23.

The same water passes or fails depending on the framework and on where it is measured. "Meets the PNEC" is incomplete without both.

### Example 2. Azithromycin: ecology has the lower number

| | WHO 2024 | AMRIA |
|---|---:|---:|
| Resistance | 250 ng/L | 250 ng/L |
| Ecological | **30 ng/L** | **30 ng/L** |

The frameworks agree. Showing only the resistance value would hide a target more than eight times lower.

The lowest PNEC is not always the test that decides the result. At WHO Good for inland water, both tests allow tenfold dilution, so the ecological limit binds at 300 ng/L in effluent. At Stringent, the resistance test allows no dilution, so it binds first, at 250 ng/L.

### How often they differ

Eighteen of 134 entries differ on an endpoint that both frameworks list. Thirteen differ on resistance (of 102 comparable) and five on ecology (of 67 comparable). Most differences are small, such as 130 against 125 ng/L, which looks like rounding. Four are large:

| Antibiotic | Endpoint | WHO 2024 | AMRIA |
|---|---|---:|---:|
| Ciprofloxacin | Resistance | 23 ng/L | 60 ng/L |
| Tetracycline | Resistance | 100 ng/L | 1,000 ng/L |
| Sulfamethoxazole | Ecological | 600 ng/L | 6,600 ng/L |
| Trimethoprim | Ecological | 312,450 ng/L | 928,000 ng/L |

**Combination products.** Each ingredient keeps its own values. No combined limit is calculated. The lowest resistance and ecological values shown for a product may come from different ingredients.

## 4. Procurement basis, letters and follow-up

### MQAS 2014 and WHO 2024

WHO's **2014 Model Quality Assurance System** (MQAS, TRS 986 Annex 3) guides procurement agencies on product quality. It sets no antibiotic wastewater criteria. Citing it as an effluent standard would be wrong.

WHO's **2024 guidance** covers wastewater and solid waste from antibiotic manufacturing and names procurers among its target audiences. It is guidance. It becomes binding only if a buyer or regulator adopts it.

Generated supplier requests say this directly. They supplement MQAS supplier qualification, and draw their technical questions from WHO 2024 and the Nordic tender criteria that Amgros presented in April 2024:

| Nordic criterion | Subject |
|---|---|
| A | Compliance with the AMRIA standard or similar, with third-party certification scored highest |
| B | Measures to achieve the PNEC, naming the value used and its source |
| C | Procedures to minimize active substance in wastewater |
| D | Procedures for handling and disposing of waste |

The requests go further than criteria A to D, for example on sampling and detection limits. Those extra questions come from WHO 2024. Whether a buyer can require them depends on its own procurement rules.

### Letters that match the evidence and the recipient

A supplier gets a letter whenever its evidence has a gap, not only when nothing is public. Two things shape the text.

**The opening states what we found.** There are five. A supplier with several kinds of record gets each one that applies, and "no public record" is only ever used alone:

| Opening | Used when |
|---|---|
| No public record | The site is not in our reviewed BSI set, and no company reporting was found. If BSI lists certificates for the company elsewhere, the letter says so |
| Company-level only | The company reports in general, but not for this product or site |
| Certificate scope | A linked site holds a certificate. The letter names what it covers and what it leaves out |
| EPA record | A linked US site has an EPA compliance flag |
| Regulator's order | A linked Indian site has a pollution board order. The letter quotes the finding, payment and appeal status, and says it is a permit or consent breach, not an antibiotic effluent measurement |

**The recipient mode states what the reader can answer.** One of three:

| Recipient | The letter asks for |
|---|---|
| Confirmed contract supplier | Evidence for each manufacturing stage of the product |
| Repackager or relabeler | The source NDC, application holder and manufacturing sites, and that the attached evidence request be **forwarded** to the maker. This is the default when the label declares only repacking or relabeling |
| Unconfirmed | The default otherwise. An editable draft, marked as one. The buyer confirms the addressee first |

Public records show who labels a product. They do not show who holds the hospital's contract, which may be a wholesaler or a purchasing group. Read each letter before sending it.

**The letter names at most five products.** A product schedule (CSV) lists all of them, and a technical annex gives every threshold and reference. Letters and products are ordered by antibiotic volume and open evidence. Volume is the list's own quantities or, where it gives none, 2025 Medicaid prescriptions.

### The Supplier Follow-Up Register

The register tracks what came back. For each supplier it covers five subjects: sites, certificate, PNEC, result with limit of quantification (LOQ), and regulatory record. Each has a status, evidence reference, document date, list of what is still missing, reviewer note and next action.

| Status | Meaning |
|---|---|
| `evidenced` | A dated document is on file, and the reviewer has confirmed that it states every required point |
| `claimed_not_evidenced` | The supplier said so, but sent nothing that shows it |
| `not_answered` | No reply on this subject |

A person judges the reply. The tool never reads or grades its text, and there is no total score. It only checks that the entry is complete: without a reference, a document date and every point confirmed, `evidenced` falls back to `claimed_not_evidenced`. The reference must look like one document: a file name, a document number or a link. "Trust us" is refused. **This checks form only.** A made-up file name such as `trust-us.pdf` passes, so the reviewer still has to open the document. The register can also write a follow-up message listing what is still open, for you to copy. Your notes stay out of it. The register can be exported as CSV, or saved as a local JSON file and loaded again. Nothing is uploaded. One record covers a supplier, so where products or sites differ, say which in the note. Keep supplier documents in your organization's own system.

**Where the questions come from.** Sykehusinnkjøp, the Norwegian hospital purchasing body, [published results from its tenders](https://www.sykehusinnkjop.no/4a5924/siteassets/bilder/nyheter/2024/miljokrav-legemidler-rapport/environmental-criteria-results-2024.pdf) in September 2024, with reasons for marking answers down. We used those reasons to decide what to ask for:

| Reason given in the anti-infectives tender | What the register asks for |
|---|---|
| Says a certified standard is followed, but not which standard or certification | Certificate number, standard and edition |
| Says the standard is met in parts of the chain, but not which parts | Site and stage for each claim |
| Says there is a routine for reaching the PNEC, but not the PNEC or its source | The value used and its source |

In that tender, 8 responses claimed the highest level on the AMRIA criterion and 2 were rated there. On the PNEC criterion, 27 claimed it and 11 were rated there. These are totals across responses, for one buyer. **They do not calibrate or validate our register**, and they do not predict how your suppliers will answer.

## 5. More-documented options and continuity of supply

An option is listed only if all of these hold:

- same **`ob_group_id`**, with an AB-series code, including any suffix, and not discontinued
- *every* linked site is certified or belongs to a company with public reporting
- every linked site ranks above the original product's best site
- no linked site has an EPA flag, hotspot location or Indian pollution board order

**1,307** of 5,235 indexed products have at least one, 929 of them antibiotics. "More documented" means more public evidence. It does not mean lower emissions and is not a recommendation to switch.

**Salts and esters are not merged.** Erythromycin base and erythromycin ethylsuccinate stay separate, and so do amoxicillin and amoxicillin/clavulanate. FDA's [Orange Book preface](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface) treats different salts and esters of one drug as different active ingredients. Approximate spelling matches are never used to call two products equivalent.

### How products are grouped: `ob_group_id`

The group is the Orange Book's own heading: ingredient, dosage form and route, strength and one A-series code. For example, `CIPROFLOXACIN HYDROCHLORIDE|TABLET;ORAL|EQ 500MG BASE|AB`. A product joins only if its application number and strength match an Orange Book row exactly. 3,570 products fall in 246 groups.

It is null when the product is unrated or discontinued, when rows conflict, or when a row lists several codes such as `AB1,AB2`. Then no comparison is made.

> **Correction.** Version 5 grouped products by FDA's free-text name and dosage form, so "TABLET" and "TABLET, FILM COATED" fell apart. It called 74 products the only one of their kind. The Orange Book contradicted all 74, and for 69 our own index already held another labeler. Version 6 makes no such claim. Where our index holds no other labeler but the Orange Book lists other applications, `orange_book_other_applications` gives the count. That applies to two products.

### Options that share a source

Several labels can lead back to one factory. For each list of options we count the distinct applications (ANDAs) and the distinct linked establishments, and warn when either count is one.

*Example.* Cefdinir 0781-2176 (Sandoz) and 63187-989 (Proficient Rx) are two labels. Both cite ANDA065330, and both link to one establishment, FEI 3002806523.

This is common: for 541 of the 1,307 products with an option, every option links to a single establishment.

This is a description, not a supply-independence score. Two sites could still share an ingredient supplier or an owner, and a link does not always mean manufacture. Confirm capacity with the supplier before counting two labels as two sources.

### No option listed

**An empty list is not proof of sole sourcing.** It can also mean the product:

- has a different code, such as AP for many injectables
- has no code we could match
- already holds the top documentation tier
- has equivalents that are no better documented
- has equivalents linked to a site with an EPA flag, a hotspot location or a pollution board order

WHO asks adopters to assess whether added criteria could disturb supply chains or raise prices unacceptably (Section 6.1, p. 40). RxFootprint applies that caution to every product with no option: *Preserve supply — escalate evidence at contract renewal.* Check shortage status separately.

**Never stop, skip or change a prescribed medicine without consulting a clinician or pharmacist.**

## 6. EPA discharge monitoring records

EPA's ECHO flag says a facility had compliance trouble. It does not say what kind. For the 25 flagged US facilities we also read their permit reports under the National Pollutant Discharge Elimination System (NPDES), called discharge monitoring reports (DMRs). Three outcomes are kept apart:

| Outcome | EPA field | What it means |
|---|---|---|
| **Numeric exceedance** | `ViolationCode` `E90` | A reported value broke an enforceable limit |
| **Overdue report** | `D80` or `D90` | A required report was not received. No conclusion about the water |
| **Action level** | `LimitTypeCode` `ALR` | A value passed an alert level. EPA does not record it as a violation |

Each violation is counted once, by its `NPDESViolationId`. If EPA returns two different rows of equal rank for one event, or a value that is not a finite number, the build stops rather than choose. The current data has neither.

**Most flagged sites have nothing to review.** Only 6 of the 25 returned any discharge report rows. Thirteen had no NPDES permit in EPA's facility report, and six had a permit but no rows. For those 19, a count of zero means *no data*, not *no violations*.

*Example.* Two flagged sites, from EPA data retrieved 25 December 2026 for October 2023 onward:

| | Fresenius Kabi, Grand Island ([NY0258636](https://echodata.epa.gov/echo/eff_rest_services.get_effluent_chart?p_id=NY0258636&output=JSON)) | Hospira, Rocky Mount ([NC0001589](https://echodata.epa.gov/echo/eff_rest_services.get_effluent_chart?p_id=NC0001589&output=JSON)) |
|---|---:|---:|
| Numeric exceedances | 2 | 0 |
| Overdue report entries | 2 | 24 |
| Action-level results | 2 | 0 |
| Antibiotic parameters | 0 | 0 |

Both Grand Island exceedances were total suspended solids at outfall 001, against a limit of 10 mg/L: 32.8 mg/L for the period ending 30 June 2024 (228% over, ID 3677031171) and 24.8 mg/L for 30 September 2026 (148% over, ID 3691924821). The two action-level results were for biochemical oxygen demand.

**The limit that applies to every one of these records:**

> Reviewed EPA NPDES parameters did not include antibiotic concentrations. Antibiotic effluent compliance remains unknown.

The permits track things like solids, oxygen demand, metals and pH. Zero exceedances is therefore not a clean result for antibiotics, and with overdue reports it may only mean the data is missing. Two exceedances say nothing about antibiotics either. A zero here must never be read as a pass.

## 7. Company and regional evidence

### 2026 AMR Benchmark

These figures describe companies, and rely on what companies reported to the Access to Medicine Foundation (Key Finding 3, from PDF page 33).

| Finding | Companies |
|---|---:|
| Assessed | 17 |
| Report on whether their own antibiotic production meets discharge limits | 10 |
| Report 100% compliance for in-house products | 7 |
| Report on supplier compliance | 8 |
| Report 100% for own and supplier products (Aurobindo, GSK, Sandoz) | 3 |
| Report WHO Stringent compliance before release, across own and supplier sites | 0 |

All reported compliance is assessed in receiving waters, after possible dilution. RxFootprint separately labels whether each company's evidence is public, partly public, shared only with the Benchmark, historical or not found. Reporting only to the Benchmark earns no public disclosure tier.

### Study regions

Twenty-six factories have a registered address in one of three regions with published measurements: 10 around Patancheru–Bollaram, 9 around Baddi and 7 in the Pearl River Delta. **None of these findings can be attributed to a particular factory.** They are maximum or single reported values from the years shown, not current conditions.

| Study | Sampled | Water | Highest value cited |
|---|---|---|---|
| Larsson et al. 2007 | 2006 | Effluent from a treatment plant shared by many manufacturers, Patancheru | Ciprofloxacin 31 mg/L |
| Fick et al. 2009 | 2008 | Lake 2, Patancheru area | Ciprofloxacin 6.5 mg/L |
| Lübbert et al. 2017 | 2016 | Sewers, Patancheru–Bollaram industrial area | Moxifloxacin 694.1 µg/L |
| Sirsa River study 2024 | July 2021 | River water, Himachal Pradesh | Ciprofloxacin 203 µg/L |
| Panwar et al. 2025 | 2023 | None. Interviews and sales records | Not applicable |
| Liu et al. 2023 | 2022 | Treated effluent from 15 unnamed plants, Pearl River Delta | Ciprofloxacin 4,782 ng/L |

### Wider context on the methods page

`/hotspots` also cites work that describes no single region or factory:

- **Wilkinson et al. 2022** sampled 1,052 sites on 258 rivers in 104 countries, once each. At 25.7% of sites at least one drug was above a level considered safe for aquatic life or of concern for resistance. It covers every source of drugs, not only factories.
- **Lambert et al. 2026** argue that numeric limits are poorly suited to controlling resistance. We show PNECs because WHO, industry and buyers use them. A result below one does not prove there is no risk.
- **Siddique et al. 2026** is the review behind the pathway diagram. We read its abstract, not the full text. The drawing, and its notes on what this site holds, are ours.

### Policy timeline

Checked on 25 December 2026. Four entries are easy to overstate. **India's draft antibiotic discharge limits are not in force.** The tribunal's April 2022 order would have kept them in use, but the Supreme Court stayed it on 17 October 2022. We found no later ruling and did not check the court's docket. The NHS requirement covers its antimicrobial *subscription* tender, not all antibiotics. India's November 2026 draft rule concerns product quality and licensing, and sets no wastewater limit.

| Date | Milestone | Source |
|---|---|---|
| 23 January 2020 | India drafts limits for 121 antibiotics in treated effluent. They never became a rule | [Down To Earth](https://www.downtoearth.org.in/health/govt-s-fast-tracking-of-draft-rules-on-antibiotic-residues-commendable-69160) |
| 6 August 2021 | India's final effluent rule for drug makers leaves the antibiotic limits out | [Supreme Court order](https://api.sci.gov.in/supremecourt/2022/25732/25732_2022_7_9_39015_Order_17-Oct-2022.pdf), which describes the rule |
| 6 April 2022 | The National Green Tribunal directs that the draft limits be followed (O.A. 136/2020). **Stayed** | [Ministry affidavit](https://www.greentribunal.gov.in/sites/default/files/news_updates/ADDITIONAL%20AFFIDAVIT%20BY%20R-76%20MOEF%20&%20CC%20in%20OA%20NO.%20497%20of%202024%20News%20item%20titled%20Impact%20of%20Pharmaceutical%20toxicity%20on%20the%20environment%20and%20its%20regulatory%20aspects.pdf) |
| 17 October 2022 | The Supreme Court admits the government's appeal and stays the tribunal's order | [Diary No. 25732/2022](https://api.sci.gov.in/supremecourt/2022/25732/25732_2022_7_9_39015_Order_17-Oct-2022.pdf) |
| March 2024 | Denmark, Iceland and Norway award points for AMRIA certification in a joint tender. Agreements from 1 April 2025 | [Amgros](https://amgros.dk/about-amgros/news/international-standard-against-resistance-to-antibiotics-included-in-nordic-tendering-procedures/) |
| 12 August 2024 | NHS subscription tender requires the BSI Kitemark | [AMRIA](https://www.amrindustryalliance.org/mediaroom/nhs-requires-compliance-with-bsi-kitemark-to-promote-responsible-antibiotic-manufacturing/) |
| 6 November 2026 | India drafts G.S.R. 983(E), which would bring antimicrobials under central approval | [Hindustan Times](https://www.hindustantimes.com/india-news/antimicrobial-makers-may-need-centre-s-nod-before-seeking-licences-101795115953664.html) |
| 23 December 2026 | Directive (EU) 2026/2649 enters into force. Member states apply it from 24 December 2028 (Article 222) | [EUR-Lex](https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng) |
| 1 April 2028 | Next joint Nordic purchasing period is due to start | [Notice](https://app.mercell.com/tender/-534408613/Joint-Nordic-Procurement-2028) |
| By 24 June 2029 | EMA sets up a programme of environmental risk assessments for medicines authorised before 30 October 2005 (Article 24) | [EUR-Lex](https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng) |

## 8. Sources left out on purpose

| Source | Decision | Why |
|---|---|---|
| [FDA drug shortages](https://open.fda.gov/apis/drug/drugshortages/) | Deferred | openFDA updates it daily. Our data is a static file refreshed quarterly, so a shortage status could be months out of date while looking current. Status also varies by package: on 25 December 2026, one package of rifampin 42806-799 was listed as available and three as unavailable. It needs a daily refresh and a visible staleness rule first. Check FDA directly |
| [WHO AWaRe 2025](https://www.who.int/publications/i/item/B09489) (Access, Watch, Reserve) | Excluded | It sorts antibiotics for stewardship, meaning how they should be *used*. It says nothing about effluent, so ranking suppliers or letters by it would mislead. It is also licensed [CC BY-NC-SA 3.0 IGO](https://creativecommons.org/licenses/by-nc-sa/3.0/igo/), which adds noncommercial and share-alike terms |
| [FDA CGMP warning letters](https://www.fda.gov/inspections-compliance-enforcement-and-criminal-investigations/compliance-actions-and-activities/warning-letters) | Excluded | They concern manufacturing quality, not wastewater. FDA also notes that later contact with a firm may have changed the status of what a letter describes |

## 9. Known limits and licensing

- **Partial market.** The search index holds 5,235 products: 4,471 active prescription antibiotics in FDA's directory and a set of common generics. ProPublica's data excludes brand-name and over-the-counter drugs, so many of the 1,168 unlinked antibiotics have only their FDA listing and label.
- **Labels change.** Declarations are as of each label's effective date. DailyMed carries what companies submit, and FDA may not have verified it.
- **Dated links.** ProPublica's file was last updated in November 2025. Sites change owners and move production.
- **US-centred compliance data.** EPA records cover US facilities. No match means unknown, not compliant.
- **EPA flags are an editorial screen.** A flag means formal action in five years, current significant noncompliance, or at least three of twelve quarters in noncompliance under one water or waste program. These thresholds are ours.
- **Hand-reviewed evidence ages.** Certificates, Indian orders and company reports were checked on 25 December 2026. Rebuilding the bulk data does not recheck them, and a certificate can expire or be withdrawn in between.
- **Name and address matching can miss or misjoin** companies and sites.
- **Regional markers are approximate.** No factory coordinates are inferred.
- **No external practitioner has validated the tool yet.** See the [validation protocol](practitioner-validation-protocol.md).

### Licensing

The published dataset mixes sources with different terms:

| Source | Terms |
|---|---|
| ProPublica `rx-inspector-data` | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): noncommercial use, credit ProPublica, link to [Rx Inspector](https://projects.propublica.org/rx-inspector/), and note changes |
| openFDA | Public domain (CC0) unless marked otherwise, per [openFDA](https://open.fda.gov/license/) |
| Health Canada Drug Product Database extract | [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada): reuse allowed with attribution |
| CMS Medicaid data | US government data, generally public domain |
| Indian tribunal filing | Facts summarized and linked. The document is not redistributed |
| WHO 2024 guidance, including the PNEC table | [CC BY-NC-SA 3.0 IGO](https://creativecommons.org/licenses/by-nc-sa/3.0/igo/). **Not public domain** |
| BSI, AMRIA and Access to Medicine Foundation | Their own terms. We cite facts and link to the source |

**The ProPublica limit covers more than its own columns.** Its file supplies 47,703 of the 48,101 factory links, and decides which common generics are in the index. Adding FDA listings and DailyMed evidence does not make the dataset independent of it. A commercial user, which may include a purchasing group, needs to settle rights with ProPublica and WHO first. Hospital or nonprofit status does not by itself answer the question. This is a description, not legal advice.

### A build without ProPublica, WHO, AMRIA or BSI data

`python3 pipeline/build_data.py --fda-only --out <DIR>` writes a separate dataset from FDA, DailyMed, EPA and CMS Medicaid inputs only. It never opens the ProPublica file. Factory links come from label declarations instead.

| | Main dataset | `--fda-only` |
|---|---:|---:|
| Searchable products | 5,235 | 3,707, all antibiotics |
| Antibiotics linked to a site | 3,303 | 2,634 |
| Product–factory links | 48,101 | 3,967 |
| Links from ProPublica | 47,703 | 0 |
| Sites | 990 | 253 |
| Products with a certified link | 80 | 0 |
| Antibiotics with Medicaid volume | 1,531 | 1,291 |
| Indian orders | 5 sites | None |
| PNEC targets, company reporting, study regions | Yes | None |
| Products with a more-documented option | 1,307 | 0 |

This removes the noncommercial sources. **It is not legal clearance.** Text inside public label records may carry separate rights, so take your own advice before selling anything built on it. Two more limits:

- **The count depends on the label cache.** The run above, on 25 December 2026, read cached labels only and had 3,019 of the 3,020 label sets it asks for. The main build had fetched them earlier, using ProPublica links to decide what to fetch first. No ProPublica row is in the output. For a fully independent run, start with an empty `pipeline/.cache/spl/`. The count may differ.
- **1,073 of its products have no linked site.** A link needs a label declaration that resolves to one FDA establishment. The rest are listed as `unlinked_fda_listed`.

**The web app never reports a missing source as an empty search.** It reads `build_mode` from `meta.json`. In this mode a banner names the missing sources on every page. Certification, company reporting, discharge targets, study regions and options read "not checked" in the lookup, audit, CSV, P&T brief and letters. If `meta.json` cannot be read, the audit offers no report, brief or letter.

To report an error, include the NDC or FEI, the exact words, and a link to a better source.

## 10. Primary sources

All were retrieved or reviewed on **25 December 2026**. "Edition" is the source's own date where it states one.

### Drug, factory and regulatory data

| Source | Edition | Used for |
|---|---|---|
| [ProPublica Rx Inspector, `ndc_fei.csv`](https://raw.githubusercontent.com/propublica/rx-inspector-data/main/ndc_fei.csv) ([README](https://github.com/propublica/rx-inspector-data)) | Last updated November 2025 | 47,705 source rows linking NDCs to factories, `api_mfr`. Two are left out, because FDA now lists those codes under a new application |
| [FDA NDC Directory via openFDA](https://download.open.fda.gov/drug/ndc/drug-ndc-0001-of-0001.json.zip) | Current file | Product names, forms, strengths |
| [FDA DECRS](https://www.accessdata.fda.gov/cder/drls_reg.zip) | Current file | Addresses and registered operations, 944 sites |
| [FDA Orange Book](https://www.fda.gov/media/76860/download) | Current file | Equivalence codes and `ob_group_id` |
| [DailyMed web services](https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm), SPL XML by `SETID` | Version and effective date stored per label | Declared establishments and operations |
| [FDA business operation codes](https://www.fda.gov/industry/structured-product-labeling-resources/business-operation) | Current page | Meaning of `C82401`, `C43360` and the rest |
| [21 CFR 207.49](https://www.law.cornell.edu/cfr/text/21/207.49), [207.77](https://www.law.cornell.edu/cfr/text/21/207.77) and [207.81](https://www.law.cornell.edu/cfr/text/21/207.81) | Current text | What is submitted, what it means and what is disclosed |
| [US EPA ECHO query](https://echodata.epa.gov/echo/echo_rest_services.get_facilities?p_ncs=325411,325412&output=JSON), NAICS 325411 and 325412 | Live service | US facility compliance |
| US EPA ECHO facility report (`dfr_rest_services.get_dfr`) and effluent chart (`eff_rest_services.get_effluent_chart`), with [EPA's guide](https://echo.epa.gov/help/reports/effluent-charts-help) | Live service | Permits and discharge monitoring events |
| [WHO Prequalification, finished products](https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products/export?page&_format=csv) | Live export | Listing counts by applicant only |
| [CMS Medicaid State Drug Utilization Data 2025](https://download.medicaid.gov/data/sdud2025_updated11242026.csv) | File modified 7 December 2026, retrieved 26 December 2026 | National outpatient prescriptions and pre-rebate spend |
| [TSPCB report in NGT O.A. 24/2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) | 11 October 2023 | Five Polepally orders and wastewater routing |
| [Ministry affidavit in NGT O.A. 24/2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/OA%20No.%2024%20of%202023%20Additional%20Affidavit%20of%20R-1.pdf) | 5 November 2025 | That the later case was still pending |
| [Supreme Court of India, Diary No. 25732/2022](https://api.sci.gov.in/supremecourt/2022/25732/25732_2022_7_9_39015_Order_17-Oct-2022.pdf) | 17 October 2022 | Stay of the tribunal's draft-limit order |
| [ClinCalc DrugStats](https://clincalc.com/DrugStats/Top300Drugs.aspx) | 2024 MEPS | Choosing common comparison drugs |

### Standards, targets and procurement

| Source | Edition | Used for |
|---|---|---|
| WHO. [*Guidance on wastewater and solid waste management for manufacturing of antibiotics*](https://www.who.int/publications/i/item/9789240097254) ([PDF](https://iris.who.int/server/api/core/bitstreams/0786ae95-e9ba-4fb4-b6ac-94cf2cea9423/content)) | September 2024 | PNECs, Good and Stringent levels, Box 5, Section 6, Annex 6 |
| AMR Industry Alliance. [PNEC Table 1](https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf) | Revision of 16 June 2026. The file name and address say February 2026 | PNEC-MIC and PNEC-ENV |
| AMR Industry Alliance. [Antibiotic Manufacturing Standard](https://www.amrindustryalliance.org/antibiotic-manufacturing-standard/) | See each certificate | Basis for BSI certification |
| WHO. [*Model quality assurance system for procurement agencies*](https://cdn.who.int/media/docs/default-source/medicines/norms-and-standards/guidelines/quality-control/trs986-annex3-who-model-quality-assurance-system-for-procurement-agencies.pdf), TRS 986, Annex 3 | 2014 | Supplier qualification context |
| Amgros. [*Introduction to environmental criteria in Nordic tenders*](https://www.lif.se/contentassets/189b260920474108ab108dc539e9a7f3/2024.04.10_environmental-criteria-in-nordic-tenders_lif.se_spe.pdf) | 10 April 2024 | Criteria A to D |
| Sykehusinnkjøp. [*Experiences from tendering with MEAT criteria in Norway/Nordics*](https://www.sykehusinnkjop.no/4a5924/siteassets/bilder/nyheter/2024/miljokrav-legemidler-rapport/environmental-criteria-results-2024.pdf) | 10 September 2024 | Reasons answers were marked down, used to design register questions |

### Certificates and company reporting

| Source | Used for |
|---|---|
| BSI directory: [KM 787696](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B787696&productid=138787) | Amoxicillin and penicillin V, Kundl |
| BSI directory: [KM 797867](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B797867&productid=138788) | Amoxicillin / clavulanic acid, Kundl |
| BSI directory: [KM 788566](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B788566&productid=140846) | Ciprofloxacin tablets, Waluj |
| BSI directory: [KM 828850](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM+828850&productid=161124) | Amikacin sulfate, Graz |
| BSI directory: [KM 844306](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844306&productid=165322), [KM 844304](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844304&productid=165321), [KM 844307](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844307&productid=165323), [KM 844308](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20844308&productid=165324), [KM 810318](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20810318&productid=151963), [KM 810319](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20810319&productid=161834) | Six Qilu Antibiotics scopes, Jinan |
| BSI directory: [KM 814095](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%20814095&productid=148396) | Pretomanid tablets, Waluj |
| BSI certificate pages: [KM 787696](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20787696), [KM 797867](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20797867), [KM 788566](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20788566), [KM 828850](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20828850), [KM 844306](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20844306), [KM 844304](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20844304), [KM 844307](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20844307), [KM 844308](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20844308), [KM 810318](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20810318), [KM 810319](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20810319), [KM 814095](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/client-directory-certificate/KM%20814095) | Effective and expiry dates, edition |
| Access to Medicine Foundation. [*2026 Antimicrobial Resistance Benchmark*](https://accesstomedicinefoundation.org/medialibrary/antimicrobial-resistance-benchmark-2026-1773667785.pdf#page=33) | Company evidence. Each report card is linked in [`companies.json`](../web/public/data/companies.json) |
| AMR Industry Alliance. [Member directory](https://www.amrindustryalliance.org/about/member-directory/) | Membership only. It never earns a disclosure tier |

### Peer-reviewed studies

1. Larsson DGJ, de Pedro C, Paxeus N. Effluent from drug manufactures contains extremely high levels of pharmaceuticals. *Journal of Hazardous Materials*. 2007;148(3):751–5. [doi:10.1016/j.jhazmat.2007.07.008](https://doi.org/10.1016/j.jhazmat.2007.07.008). The dataset links to an [open copy](https://www.pfigueiredo.org/medicamentos.pdf#page=2).
2. Fick J, et al. Contamination of surface, ground, and drinking water from pharmaceutical production. *Environmental Toxicology and Chemistry*. 2009;28(12):2522. [doi:10.1897/09-073.1](https://doi.org/10.1897/09-073.1)
3. Lübbert C, et al. Environmental pollution with antimicrobial agents from bulk drug manufacturing industries in Hyderabad, South India, is associated with dissemination of extended-spectrum beta-lactamase and carbapenemase-producing pathogens. *Infection*. 2017;45(4):479–91. [PubMed 28444620](https://pubmed.ncbi.nlm.nih.gov/28444620/)
4. Ecological and human health risk assessment of pharmaceutical compounds in the Sirsa River of Indian Himalayas. 2024. [doi:10.1016/j.envpol.2024.123668](https://doi.org/10.1016/j.envpol.2024.123668), [PubMed 38442820](https://pubmed.ncbi.nlm.nih.gov/38442820/)
5. Panwar A, et al. Mapping antibiotic pollution and tracking drivers of environmental AMR in a North Indian pharmaceutical hub. *Frontiers in Microbiology*. 2025;16. [doi:10.3389/fmicb.2025.1658029](https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2025.1658029/full)
6. Liu et al. Spatial distribution and risk assessment of antibiotics in 15 pharmaceutical plants in the Pearl River Delta. *Toxics*. 2023. [PMC10143516](https://pmc.ncbi.nlm.nih.gov/articles/PMC10143516)
7. Wilkinson JL, et al. Pharmaceutical pollution of the world's rivers. *PNAS*. 2022;119(8):e2113947119. [PMC8872717](https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717/)
8. Lambert H, Panwar A, Taneja N, Wellington E. Waste-ing antibiotics: antimicrobial resistance, environmental pollution and unsettled science in the governance of pharmaceutical manufacturing. *Social Science & Medicine*. 2026;400:119292. [doi:10.1016/j.socscimed.2026.119292](https://doi.org/10.1016/j.socscimed.2026.119292)
9. Siddique KR, Bose D, Bhattacharya R, Rodriguez RV, Maity S. Pharmaceutical pollution in India: industrial clustering, environmental hotspots, antimicrobial resistance, and regulatory gaps. *Current Environmental Health Reports*. 2026;13(1):46. [doi:10.1007/s40572-026-00565-3](https://doi.org/10.1007/s40572-026-00565-3)

## 11. Indian pollution board orders

Five factories in the Polepally special economic zone, Telangana, carry an order from the Telangana State Pollution Control Board (TSPCB). We matched each by hand to its FDA registration, on company name and survey or plot numbers. The source is the Board's 92-page [report of 11 October 2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) to the National Green Tribunal (NGT), O.A. 24/2023.

> **These are permit and consent breaches, not antibiotic effluent measurements.** The joint committee found *partial* non-compliance with consent conditions and Board directions. It saw no treated or untreated effluent leaving any unit. The filing contains no antibiotic concentration.

Each unit was charged ₹18.25 lakh (₹1,825,000) on 5 January 2021, for 365 days. The tribunal directed recovery on 15 January 2021 (O.A. 189/2019).

| Unit (FEI) | Wastewater goes to | Payment | Indexed products linked |
|---|---|---|---:|
| Aurobindo Pharma, Unit VII (3007373532) | PETL, Patancheru | **Filing contradicts itself** | 131 (110 antibiotics) |
| APL Healthcare (3011255967) | PETL, Patancheru | Reported paid | 68 (64 antibiotics) |
| Eugia SEZ, formerly Aurobindo Unit XVI (3011905047) | PETL, Patancheru | Reported paid | 24 (24 antibiotics) |
| Shilpa Medicare (3009876430) | PETL, Patancheru | Reported paid | 0 |
| Amneal Oncology (3005903939) | **MANA CETP, Mallapur** | Reported paid | 0 |

- **Unit VII.** The filing says every unit paid (p. 8 and 12). Unit VII's own table says the compensation was not deposited while the company went to the High Court (p. 75). We report both.
- **Amneal.** It sends wastewater to MANA CETP, not PETL (p. 51, 54 and 56). One older condition still names PETL (p. 54).
- **Routing is not a finding.** PETL is Patancheru Enviro Tech Ltd., a common effluent treatment plant (CETP). Knowing where wastewater is trucked says nothing about what it contains. It does not put these factories in the Patancheru study region.
- **Closure orders.** Shilpa and Amneal had closure orders of 27 July 2019, revoked on 29 November 2021.
- **Appeals.** Appeals 6 to 9 of 2021, by "Aurobindo Pharma Limited & others", were dismissed on 4 February 2022. The filing does not name the other appellants, so we say so for the other four units.
- **Status.** The later case, O.A. 24/2023, was still pending in November 2025. We did not check it after that.
- **Not matched.** Two Hetero sites at the same address were left out, because the filing and FDA use different unit numbers.

**What an order changes.** It sets no tier, EPA flag or regional flag. It does stop a site from qualifying a product as a more-documented option. In version 5, 445 products (144 antibiotics) were offered an option linked to one of these sites. In version 6, none is.

## 12. Medicaid volume

Volume shows which gaps matter most. It comes from CMS [State Drug Utilization Data 2025](https://download.medicaid.gov/data/sdud2025_updated11242026.csv). We read only the national rows (`State = XX`), because adding the state rows would count each prescription twice. Fee-for-service and managed care are added together, across quarters and package sizes, for each exact product NDC.

| Indexed antibiotics, 2025 | Value |
|---|---:|
| NDCs with volume | 1,531 of 4,471 |
| Prescriptions | 57,318,158 |
| Reimbursed, before rebates | $1.705 billion |
| Prescriptions with no certified site and no publicly reporting company | 66.7% ($1.383 billion) |
| Prescriptions for a product with a documented API site | 2.1% |

The 66.7% includes products with no linked site, which are 13.7% of prescriptions. Volume is concentrated: 39 NDCs account for half of all prescriptions, and 100 NDCs for 73.5%.

**What it is not:**

- **Not hospital spending.** It covers Medicaid outpatient drugs, so inpatient use is missing and injectables look small.
- **Not net cost.** Rebates are not deducted.
- **Not the whole market.** Medicare, commercial and cash prescriptions are missing.
- **Not zero when blank.** CMS withholds small counts, so a missing value is unknown. Two products that share a billing code also get none.
- **Not evidence about a site.** It never changes a tier.

## 13. Canada methodology and sources

**No public Canadian record we found names the factory for a DIN.** The `/canada` page reports that gap and helps a hospital ask about it. It links no DIN to a factory, certificate or pollution source.

### Which products are included

- **Source:** Health Canada's Drug Product Database extract, [`allfiles.zip`](https://www.canada.ca/content/dam/hc-sc/documents/services/drug-product-database/allfiles.zip), dated 1 December 2026. *Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).*
- **Rule:** human products whose current status is Marketed, and which have an ATC J01 code or an ingredient in our PNEC table. That gives 567 DINs from 69 DIN owners.
- **Discharge targets:** ingredient names are matched whole, after removing salt names and applying reviewed spellings. Of 455 J01 products, 445 (97.8%) match. No target is guessed for the other 10.
- **DIN owner:** the company named in the DPD. It is often an importer or brand owner, so we never call it the manufacturer.

### Critical and Vulnerable Drug List

Health Canada's [list](https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/drug-shortages/critical-vulnerable-list.html), modified 13 April 2026, names ingredients and routes, not DINs. We flag a DIN only when its exact set of active ingredients and its route group (oral or parenteral) match an entry. A combination matches only an entry for that combination. This flags 224 DINs. It is our match, not Health Canada's, and a listing does not mean a current shortage.

### Where the factory names are kept

| Record | What it holds | Public by DIN? |
|---|---|---|
| [Certified Product Information Document (CPID)](https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/applications-submissions/templates/certified-product-information-document-chemical-entities-cpid-applications-submissions-drug-products.html) | Section 2.3.S.2.1 names the active ingredient makers. Section 2.3.P.3.1 names the finished-dose makers | No |
| [Foreign building annexes](https://www.canada.ca/en/health-canada/services/drugs-health-products/compliance-enforcement/good-manufacturing-practices/guidance-documents/guidance-evidence-demonstrate-drug-compliance-foreign-sites-0080/listing-foreign-buildings-del.html) of a Drug Establishment Licence (DEL) | Foreign sites an importer uses, for finished products and for active ingredients | No |
| [Drug and Health Product Inspections Database](https://www.canada.ca/en/health-canada/services/inspecting-monitoring-drug-health-products/drug-health-product-inspections.html) | Inspections and licensed establishments. Health Canada's page, dated 18 December 2026, says it is temporarily offline for cybersecurity reasons | No |

The letters and the RFP insert ask for the first two records by section number.

**Interchangeability.** Ontario's [Drug Interchangeability and Dispensing Fee Act](https://www.ontario.ca/laws/statute/90p23), s. 2, does not apply to drugs that a public hospital dispenses to its patients or outpatients. The [Ontario Drug Benefit Act](https://www.ontario.ca/laws/statute/90o10), s. 3, does not apply to insured services. We therefore use no ODB group to suggest a substitute.

### Canadian water and policy evidence

| Source | What it supports | What it does not |
|---|---|---|
| Kleywegt S, et al. *Science of the Total Environment*. 2019;646:257–264. [doi:10.1016/j.scitotenv.2018.07.240](https://doi.org/10.1016/j.scitotenv.2018.07.240) | Five Ontario drug plants discharged active ingredients directly to sewers. The highest reported penicillin concentration was 14,300 ng/L | It is a sewer maximum, before treatment and dilution, so it must not be divided by a PNEC. We do not guess the plants, and link no DIN to them |
| Taing L, Whitelaw H, Wilson MG. [Rapid synthesis of environmental AMR knowledge and surveillance in Canada](https://www.mcmasterforum.org/docs/default-source/product-documents/rapid-responses/rapid-synthesis-of-environmental-antimicrobial-resistance-(amr)-knowledge-and-surveillance-in-canada.pdf?sfvrsn=55203084_3). McMaster Health Forum, 6 February 2025 | Oversight of manufacturing pollution "remains limited in Canada and globally" | It measures no factory |
| ECCC, National Pollutant Release Inventory: [2016 deletions (archived)](https://web.archive.org/web/20200414142905/https://www.canada.ca/en/environment-climate-change/services/national-pollutant-release-inventory/public-consultations/proposals-changes/proposed-substances-deletions-2016.html) and [current list](https://www.canada.ca/en/environment-climate-change/services/national-pollutant-release-inventory/substances-list/threshold.html) | Tetracycline hydrochloride was removed for 2016. No antibiotic is reportable now | A missing report is not a zero release |
| [CARSS](https://health-infobase.canada.ca/carss/amu-community-sector.html), 2024 | Retail pharmacies dispensed 24.4 million **antimicrobial** prescriptions | The count is not limited to antibiotics, and leaves out hospitals |

### Limits

- The index is a snapshot. Rebuild it with `python3 -m pipeline.canada --refresh`. The transparency notices are reviewed by hand and do not refresh.
- A valid DIN for another kind of drug, or for a product no longer marketed, is reported as "not in this index".
- The French letters and RFP insert use Health Canada's French terms, but no procurement lawyer or professional translator has reviewed them.
