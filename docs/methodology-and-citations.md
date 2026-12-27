# Methodology and primary sources

RxFootprint follows one chain of evidence for each US drug product code:

**product label → declared operation → establishment → certificate or regulatory record → what is still left to ask the supplier.**

It reports what each record establishes and what it leaves open. It holds no antibiotic discharge measurements for any factory, and it does not score pollution.

**Data snapshot:** sources retrieved 25–27 December 2026. [`meta.json`](../web/public/data/meta.json) is the authority on counts, and holds SHA-256 values for the bulk downloads. If a number here disagrees with it, trust `meta.json`. This page describes **version 10.0.0**. Sections 1 to 12 cover the US antibiotic baseline, [Section 13](#13-canada-methodology-and-sources) covers Canada, [Section 14](#14-falsifiability-and-empirical-validation-agenda) says how the project could be proved wrong, [Section 15](#15-factory-coordinates-and-map-precision) documents factory geocoding and `/map`, and [Section 16](#16-everyday-us-prescription-medicines-epa-tri-2025-and-eu-water-context) covers the everyday US prescription drugs expansion. How well the data repeats its sources is tested in the [accuracy audit](accuracy-audit.md) and [geocoding audit](geocoding-audit.md). Build rules are in the [pipeline README](../pipeline/README.md).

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
14. [Falsifiability and empirical validation agenda](#14-falsifiability-and-empirical-validation-agenda)
15. [Factory coordinates and map precision](#15-factory-coordinates-and-map-precision)
16. [Everyday US prescription medicines, EPA TRI 2025, and EU water context](#16-everyday-us-prescription-medicines-epa-tri-2025-and-eu-water-context)

## 1. Evidence and attribution rules

### What a record can and cannot show

| Record | Establishes | Does not establish |
|---|---|---|
| DailyMed label operation | The labeler declared that this establishment performs this operation for this product code | Which site made a given bottle or lot, or that FDA approved the site |
| Maker named in label text | What the label's own sentence says | An FDA establishment record, or which factory made the product. Even where the name and place match one registration, the link stays unconfirmed |
| Same-application lead | That another label under the same FDA application names a site | Where this product is made |
| ProPublica `api_mfr = TRUE` | The labeler indicated this site made only the active ingredient (API) for this NDC | The finished-dose site |
| ProPublica link with blank `api_mfr` | The site is linked to the NDC | What the site did. We show "unspecified" |
| FDA DECRS `OPERATIONS` | What the establishment is registered to do | What it did for any NDC |
| BSI certificate | The named product was certified at the named site to the AMRIA standard | Other products, stages or addresses, or any WHO level |
| Company report | What the company says across its operations | A result for one site or product |
| EPA ECHO match | US compliance history for a matched facility | Antibiotic discharge |
| EPA discharge report | Whether a permitted parameter, such as suspended solids, exceeded its limit | Antibiotic concentrations, which the permits we reviewed do not cover |
| E-PRTR archive record | What a European site reported to the EU pollutant register, 2007–2019 | Current releases, or any antibiotic. The register lists none |
| Indian pollution board order | That a regulator charged a named unit over its permit conditions | Any antibiotic concentration |
| CMS Medicaid volume | National outpatient prescriptions and pre-rebate spend for an NDC | Hospital use, or anything about a site |
| Regional study | Concentrations measured in an area at a time | Which factory was responsible |
| No record found | A gap in the public evidence | Pollution or compliance |

### Three kinds of site evidence stay separate

| Evidence | Tied to this product? | Date |
|---|---|---|
| **Label declaration** (DailyMed) | Yes. The label ties each operation to a product code | The label's own version and effective date |
| **Historical link** (ProPublica) | Yes, but the role is usually blank | File last updated November 2025 |
| **Registered capability** (FDA DECRS) | No. It covers the whole site | Current registration, with its expiration date |

A site registered for API manufacture may have made only the tablets for a given NDC, or neither. A capability is never shown as a product role.

> **Correction.** Earlier versions of this page said no source states the finished-dose site for a specific NDC. That was wrong. Many DailyMed labels do. We had not read them.

### An address match is not proof

ProPublica tied some products to a site by address alone (`ADDRESS_MATCH`). Version 6 treated those links like any other. Version 7 checks each one against the current label:

| What the label shows | Result |
|---|---|
| It names the site by establishment ID | The link is confirmed, and keeps `historical_linkage_method: ADDRESS_MATCH` |
| Its text names the registered firm as the maker | Still unconfirmed. The link may keep a company or certificate tier |
| Its text names another country, or another state for a US site | `address_match_contradicted`. No tier is credited |
| Neither | Unconfirmed. No tier is credited |

**987** links in the index stay unconfirmed, and the label's text contradicts 73 of them. An unconfirmed link never sets an EPA or regional flag and never supports an option. The unsupported EPA flags this removed are listed in the [accuracy audit](accuracy-audit.md#corrections-v3-to-v8).

### A site can be linked and no longer registered

Links go back years. `registration_active` is true only where FDA's registration file lists the site and its `EXPIRATION_DATE` had not passed on the build date. 949 of 995 sites pass. Of the 20 sites linked to Teva, 11 do. The other nine are historical links, not current suppliers.

An FEI can cover several buildings. We show the last active row that lists manufacture or API manufacture. We keep the last active row instead if it already matches an EPA record or if none lists either type of manufacture. The name and expiration come from the displayed row. The operations cover every active row under that FEI, so the displayed building need not perform them all.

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

A repackager's label often names only the repackager. Some also name the product they started from (`asEquivalentEntity` in the XML). We follow that pointer to the source product's own label. Where nothing else links the product and that source names a source of its own, we take **one more step**, and stop. `source_chain` lists each step. The source's declarations are shown as the source's, never as the repackager's.

We compare the two products before using the source's declarations:

| Comparison | Result |
|---|---|
| Application, ingredients, strength, route and dosage form all match | Source declarations are used |
| Only the dosage form differs | Source declarations are shown with a warning, as partly documented at most |
| Application, ingredients, strength or route differ or are missing | Source declarations are not used |
| The pointer or the source label is missing, or there is more than one | Source declarations are not used |
| A second step is needed | Every one of these must match at both steps, dosage form included |

*Example.* 50090-1648 is ciprofloxacin 500 mg from A-S Medication Solutions.

| | 50090-1648 | Source, 16571-412 |
|---|---|---|
| Labeler | A-S Medication Solutions | Rising Pharma Holdings |
| Declared operations | Repack, relabel | Manufacture and analysis, at two Unique Pharmaceutical Laboratories sites |
| Application | ANDA076639 | ANDA076639 |
| Dosage form | `TABLET` | `TABLET, FILM COATED` |

The dosage forms differ, so the link is marked as a form discrepancy. The supplier has to explain it.

**Coverage is nearly complete for antibiotics.** We read 3,577 of the 3,579 label sets we asked for. They cover **4,456 of the 4,471 indexed antibiotics (99.7%)**. The other **15 have not been checked**. Among the 4,456 that have:

| `spl_status` | Antibiotic NDCs | Meaning |
|---|---:|---|
| `direct_declared` | 1,489 | The label declares operations for this product |
| `source_linked` | 1,307 | The label leads to a source label that declares them |
| `repack_only` | 528 | Only repacking or relabeling is declared, and no usable source declaration was found |
| `no_operations` | 1,132 | We read the label. It declares nothing |

`not_fetched` means we have not looked. It does not mean the label is silent. Totals are under `spl_coverage` in `meta.json`.

**The index lists every active antibiotic in FDA's directory.** Of the 4,471, **3,829** link to a site and **642** have `site_link_status: unlinked_fda_listed`. Of the linked ones, 188 rest on [label text alone](#a-maker-and-place-printed-on-the-label). Of the unlinked ones, 88 have a [same-application lead](#same-application-leads) and 554 have nothing.

**The API gap depends on what you count.** Repackagers list one application many times, so we publish both denominators:

| Antibiotics with no named API maker | Counted | Share |
|---|---:|---:|
| Product codes linked to a site. This is the app's headline | 3,710 of 3,829 | **96.9%** |
| All product codes | 4,471 | **97.3%** |
| FDA applications (856 ANDA, 178 NDA) | 1,034 | **93.8%** |

137 product codes list no application number and are left out of the last row. 156 applications have no linked site. The 1,835 repackager codes are 41% of the antibiotics here and 0.03% of their Medicaid prescriptions.

**A build can read fewer labels.** Each run has a four-minute download budget, and labels linked to a certified site, an EPA flag, a historical API link or many sites are fetched first. Running the build again resumes where it stopped.

**Label declarations also added 834 links, at 176 sites.** For example, the label of 67184-1007 declares finished-dose manufacture at Qilu Antibiotics, a site missing from ProPublica's links for that product. A label adds a site when all of these hold:

- the product's own label, or a *verified* source label, declares API manufacture, manufacture or finished-dose manufacture there
- the establishment's DUNS number matches exactly one FDA registration
- the historical data does not already have the link

409 come from the product's own label (`DAILYMED_SPL`) and 425 from a source label (`DAILYMED_SPL_SOURCE`). Of the 425, 18 needed two steps (`DAILYMED_SPL_SOURCE_2HOP`, new in version 8). Packing, labeling, testing, milling and sterilizing never add one. These links carry `source_id: dailymed_spl`.

### Makers named in label text

Many labels print a sentence such as "Manufactured by: Lupin Limited, Goa 403722, India". We keep it in `label_prose_maker`, with its role, label section and any country named. It covers 3,810 indexed antibiotics, 526 of them with no linked site.

| Rule | Detail |
|---|---|
| Which statement wins | "Manufactured by", then "Manufactured for", then "Distributed by" |
| When it is null | No company is named, only a repackager is named, or two unrelated makers are named |
| Country | Taken from the statement, or from a "Made in" line just after it. A distributor's address never sets it |
| Flattened columns | Two names follow the order of the two headings. A Canadian province in the first address and a US ZIP in the second let us assign a single printed “Canada” to the first column |
| Shared labels | A package panel counts only for the product codes it prints |
| Devices | Instructions for Use that name no company found elsewhere on the label are skipped, so a nebulizer's maker is not taken for the drug's |
| What it can change | It never closes a gap. It can support or contradict an address match, as described above, or add an unconfirmed link, as described next |

The app marks it as an unverified statement. Against one person's reading of 100 labels, it was right on 80 of 81 after one fix (98.8%, 95% interval 93.3 to 99.8%). An independent AI reviewer then read 95 other labels from version 8.0.0 and found 97.5% precision and 95.1% recall. Version 8.0.1 corrected the maker and role errors. Version 8.0.2 recovered the printed country on three flattened labels. See the [audit](accuracy-audit.md#second-pass-by-an-ai-reviewer-v801).

### A maker and place printed on the label

Some labels declare no establishment and print only a sentence, such as "Manufactured by: Hikma Pharmaceuticals, P.O. Box 182400, Amman 11118 − Jordan". Where nothing else links the product, and the company and place match **exactly one** FDA registration under a reviewed rule, version 8 adds a link with `linkage_method: SPL_PROSE_UNIQUE_FEI` and `prose_match_unconfirmed: true`. This applies to **188 products**. For some, the sentence is on the source product's label.

| The link shows | The link never brings |
|---|---|
| The site's name, address and FEI | An EPA flag or record |
| Which label prints the text, and what it was matched on | A regulator's order, certificate, company tier or study region |
| The tag "Unconfirmed label-text match" | Support for a more-documented option |

The five-row matrix stays "Unresolved" for all of them. The letter opens by asking the labeler to confirm the site. No person has checked these matches against a second source.

Version 8.0.0 had 194. An independent AI reviewer approved 188, and version 8.0.1 withdrew the other six. Four Apotex-labeled products name two Qilu plants in Jinan, and the first was lost in a table column. Two print only Apotex's company address in Toronto, which appears on products from more than one Apotex site. None of the six was shown to name a wrong factory. Each failed the claim that only one factory fits.

### Same-application leads

For 88 of the 642 unlinked products, another labeler's product under the **same FDA application** declares a finished-dose site. We show it as a **"Same-application lead — not a direct NDC site link"**, with the application number, the sites and the product codes it came from. It counts in no total and carries no tier, certificate, EPA record or order. Eight applications name more than one site, and the page then says that this product's site is unknown. In a test on labels that name their own maker, 9 of 589 single-site leads were wrong.

### The historical ProPublica role field

In ProPublica's file, `api_mfr` is positive on **1,065 rows covering 891 NDCs**. With API sites declared on labels added, the dataset names an API site on 1,162 links covering 953 NDCs, 95 of them antibiotics. The field is kept as a second, dated source of ingredient-maker evidence. If neither the label nor `api_mfr` names an API site, the API site is unresolved.

### Conflicting evidence stays visible

A product can link to several sites, and no public record says which one made a given package. The headline tier shows the *strongest* linked site. Six independent flags sit beside it: certified, company disclosed, undisclosed, EPA flag, hotspot context and conflicting evidence.

"Conflicting" means a certificate or public company report coexists with an EPA flag or a hotspot location. This applies to **226** indexed products. Of those, 50 link to more than one site.

*Example.* NDC 63323-284 (vancomycin 1 g) links to five sites. One has an EPA flag, one is in a study region and three have no public disclosure we found. The headline badge says only "Undisclosed", so the app lists the rest beside it.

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

BSI publishes a directory of certificates under the AMRIA standard. We hold **57 of them, at 16 sites linked to a US product**. That is the *reviewed BSI set*. Another 13 are near misses: the certificate and the FDA registration look alike but differ in address or scope, so they are not matched. `meta.bsi_certificate_review` lists them with the reason for each.

**We do not copy the directory.** It is BSI's own publication. Versions 5 and 6 shipped a snapshot of it, and version 7 removed that file. The build now reads a small hand-checked table in `pipeline/bsi.py`, and every record links to its entry on BSI's site.

The app therefore says **"not in our reviewed BSI set,"** and never "not certified."

**Company counts are separate.** `companies.json` carries `bsi_company_certificate_count`, the number a search of BSI's directory showed for a company or its subsidiaries on 26 December 2026. The leaderboard shows it beside the count of US-linked sites. GSK, for example, has 43 certificates worldwide and none at a site we link to it. A company count never credits a site or a product.

### Certificates reviewed for version 4

The eleven below were checked one by one on BSI's certificate pages. Version 5 added 45 more, and version 8 one: KM 819619, for Tygacil (tigecycline) at Wyeth Lederle in Catania, Italy, in force 18 December 2024 to 17 December 2027. They are in `factories.json`, under `bsi_amr.certificates`, with the same fields.

| Certificate | Site | Named scope | AMRIA edition | In force | Product credit |
|---|---|---|---|---|---|
| KM 787696 | Sandoz, Kundl, Austria | Enzymatic amoxicillin and penicillin V | May 2025 (2.1) | 15 Oct 2026 to 11 Oct 2029 | None at the top tier. Partial context on 30 links |
| KM 797867 | Sandoz, Kundl, Austria | Amoxicillin / clavulanic acid | May 2025 (2.1) | 15 Oct 2026 to 11 Oct 2029 | 18 links |
| KM 844306 | Qilu Antibiotics, Jinan, China | Ceftriaxone sodium for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 15 links |
| KM 844304 | Qilu Antibiotics, Jinan, China | Cefazolin sodium for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 9 links |
| KM 844307 | Qilu Antibiotics, Jinan, China | Cefepime hydrochloride for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | 6 links |
| KM 810318 | Qilu Antibiotics, Jinan, China | Meropenem for injection | May 2025 (2.1) | 11 Aug 2026 to 26 Mar 2028 | 4 links |
| KM 844308 | Qilu Antibiotics, Jinan, China | Ceftazidime for injection | May 2025 (2.1) | 22 Sep 2026 to 21 Sep 2029 | None. No indexed product matched |
| KM 810319 | Qilu Antibiotics, Jinan, China | Cefoperazone sodium, *ingredient only* | May 2025 (2.1) | 11 Aug 2026 to 26 Mar 2028 | None. No indexed product matched |
| KM 788566 | Mylan H-12 & H-13, Waluj, India | Ciprofloxacin hydrochloride tablets, all doses | May 2025 (2.1) | 18 Jun 2025 to 9 Jan 2027 | None. No indexed product matched |
| KM 814095 | Mylan H-12 & H-13, Waluj, India | Pretomanid tablets, all doses | May 2025 (2.1) | 12 Nov 2025 to 9 Jan 2027 | None. No indexed product matched |
| KM 828850 | Fresenius Kabi, Graz, Austria | Amikacin sulfate | June 2022, amended September 2022 | 15 Jul 2025 to 14 Jul 2028 | None. Address unresolved |

Dates are from BSI's certificate pages on 25 December 2026.

**In version 8, 79 products earn the top tier: 36 at Qilu Antibiotics, 18 at Sandoz, 14 at ACS Dobfar, 9 at Pfizer Ireland and 2 at Wyeth Lederle.** In version 7, six amoxicillin/clavulanate products lost the credit because only an address tied them to Kundl and no label text supported it. Two of those labels name Lek in Slovenia. The Pfizer credit is for azithromycin made as an ingredient (KM 782472), where the product's label declares API manufacture at that site. Most of the 57 certificates credit no indexed product. Neither Mylan certificate in the table does. A link means the certificate's product, stage and site match the record. It does not mean the site made a given vial.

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
- **A tier changes only when the data is rebuilt.** If a crediting certificate lapses between builds, the page shows the warning beside the old tier. The first crediting certificate to expire is KM 819619, on 17 December 2027. KM 782472 follows on 4 February 2028 and KM 810318 on 26 March 2028.
- `expired` means we have no newer date on file. It does not mean the certificate was withdrawn.

- **KM 797867.** The directory does not state dosage form or strength. RxFootprint classifies the combination as finished dose. That is our classification. It does not show that Kundl made the API. One product, 0781-1943, had lost the credit it had in version 2: its extended-release tablet also contains amoxicillin *sodium*, a salt the certificate does not name.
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

**Letters go to the labeler by default.** A hospital buys from the firm on the label, not from the plant. Every labeler whose products have an evidence gap gets one letter, covering all its products on the list. That includes products with **no linked factory**, because the labeler is the one firm that can name the sites. In the full index this reaches all 642 unlinked antibiotics, 188 of them injectables. A toggle groups letters by **linked factory** for a buyer who already knows the supply chain. That view has no letter for an unlinked product, and says how many it leaves out.

**The opening states what we found.** There are seven. A supplier with several kinds of record gets each one that applies. "No public record" is used only where nothing else is known of the linked sites:

| Opening | Used when |
|---|---|
| EPA record | A linked US site has an EPA compliance flag. The letter says that our screening threshold set the flag, not EPA |
| Regulator's order | A linked Indian site has a pollution board order. The letter quotes the finding, payment and appeal status, and says it is a permit or consent breach, not an antibiotic effluent measurement |
| Certificate scope | A linked site holds a certificate. The letter names what it covers and what it leaves out |
| Company-level only | The company reports in general, but not for this product or site |
| No public record | No certificate is matched to the site, and no current company disclosure was found. If BSI lists certificates for the company elsewhere, the letter says so |
| Label text only | The only tie to a site is a maker and place printed on a label. The letter says that no facility ID confirms it, asks for confirmation, and mentions no certificate, report, EPA record or order |
| No factory on record | No public source ties the product to a site. The letter asks the labeler to name the finished-dose and API sites |

**What a letter says about our review.** It cites "14 benchmarked companies", which is the number with `amr_benchmark_2026_assessed`, and never all 44. A subsidiary whose parent reports is not told that this covers its site. EPA counts travel with the note that qualifies them.

**The recipient mode states what the reader can answer.** One of three:

| Recipient | The letter asks for |
|---|---|
| Confirmed contract supplier | Evidence for each manufacturing stage of the product. This is the default when the list gives a contract number |
| Repackager or relabeler | The source NDC, application holder and manufacturing sites, and that the attached evidence request be **forwarded** to the maker. This is the default when the labels declare only repacking or relabeling |
| Unconfirmed | The default otherwise. An editable draft, marked as one. The buyer confirms the addressee first |

Public records show who labels a product. They do not show who holds the hospital's contract, which may be a wholesaler or a purchasing group. Read each letter before sending it.

**The letter names at most five products.** A product schedule (CSV) lists all of them, and a technical annex gives every threshold and reference. Contracts in their renewal window come first. Other letters, and all products, are ordered by antibiotic volume and open evidence. Volume is the list's own quantities or, where it gives none, 2025 Medicaid prescriptions.

### Contract columns

A list can carry five optional columns: `contract_number`, `award_tier`, `contract_expiry`, `unit_price` and `unit_of_measure`. All of it stays in the browser.

- A contract with fewer than 180 days left is in its **renewal window**. A date the tool cannot read is reported and ignored, never guessed.
- Quantities in different units, such as cartons and vials, are not added together. The volume figures are then left out.
- Prices are shown and exported as written. They are never compared or added up.

### The Supplier Follow-Up Register

The register tracks what came back. For each supplier it covers five subjects: sites, certificate, PNEC, result with limit of quantification (LOQ), and regulatory record. Each has a status, evidence reference, document date, list of what is still missing, reviewer note and next action.

| Status | Meaning |
|---|---|
| `evidenced` | A dated document is on file, and the reviewer has confirmed that it states every required point |
| `claimed_not_evidenced` | The supplier said so, but sent nothing that shows it |
| `claimed_confidential` | The supplier said it will not share this because it is confidential |
| `refused` | The supplier declined to answer |
| `not_answered` | No reply on this subject |

The request itself has a status too: `not_contacted`, `sent`, `no_response`, `refused`, `claimed_confidential` or `replied`. A firm that was never asked and one that will not answer are different records.

A person judges the reply. The tool never reads or grades its text, and there is no total score. It only checks that the entry is complete: without a reference, a document date and every point confirmed, `evidenced` falls back to `claimed_not_evidenced`. The reference must look like one document: a file name, a document number or a link. "Trust us" is refused. **This checks form only.** A made-up file name such as `trust-us.pdf` passes, so the reviewer still has to open the document. The register can also write a follow-up message listing what is still open, for you to copy. Your notes stay out of it. The register is saved in this browser's `localStorage` as you work, with one store for `/audit` and another for `/canada`. It can be exported as CSV, or saved as a JSON file and loaded again. Nothing is uploaded, but anyone using the same browser profile can read it, so clear it on a shared computer. One record covers a supplier, so where products or sites differ, say which in the note. Keep supplier documents in your organization's own system.

**Where the questions come from.** Sykehusinnkjøp, the Norwegian hospital purchasing body, [published results from its tenders](https://www.sykehusinnkjop.no/4a5924/siteassets/bilder/nyheter/2024/miljokrav-legemidler-rapport/environmental-criteria-results-2024.pdf) in September 2024, with reasons for marking answers down. We used those reasons to decide what to ask for:

| Reason given in the anti-infectives tender | What the register asks for |
|---|---|
| Says a certified standard is followed, but not which standard or certification | Certificate number, standard and edition |
| Says the standard is met in parts of the chain, but not which parts | Site and stage for each claim |
| Says there is a routine for reaching the PNEC, but not the PNEC or its source | The value used and its source |

In that tender, 8 responses claimed the highest level on the AMRIA criterion and 2 were rated there. On the PNEC criterion, 27 claimed it and 11 were rated there. These are totals across responses, for one buyer. **They do not calibrate or validate our register**, and they do not predict how your suppliers will answer.

## 5. More-documented options and continuity of supply

An option is listed only if all of these hold:

- same **`ob_group_id`**, with the exact same AB-series or **AP** code, and not discontinued
- a **different FDA application**. Another label on the same ANDA or NDA is the same source
- a shared route class, so an oral product never meets an injected one
- *every* linked site is certified or belongs to a company that publishes compliance results
- every linked site ranks above the original product's best site
- no linked site has an EPA flag, hotspot location, Indian pollution board order, unconfirmed address match or unconfirmed label-text match

**876** of 5,235 indexed products have at least one, 648 of them antibiotics: 810 rated AB and 66 rated AP. "More documented" means more public evidence. It does not mean lower emissions and is not a recommendation to switch.

> **Correction.** Version 6 listed options for 1,307 products. For 75 of them, at least one option was sold under the product's own ANDA, so it was the same source under another name. For 822, at least one option was known only from an address match. Version 7 has none of either.

### Injectables (`AP`)

FDA codes most generic injectables AP. Version 6 grouped 360 of them and offered options for none, because it listed only AB-rated ones and could not match many strengths. The Orange Book writes "EQ 1GM BASE/VIAL" where the NDC Directory writes "1 g/20mL" or "50 mg/mL".

Version 7 compares amounts per container, or per millilitre, **within one application**. It uses the package volume where the listing gives only a concentration, allows 2% for rounded volumes, and joins a listing only when exactly one Orange Book row fits. "50 mg/mL" with no package volume stays unresolved.

| AP-rated injectables | Count |
|---|---:|
| With an Orange Book group (360 in version 6) | 714 |
| With an equivalent under another application | 705 |
| With a more-documented option | 66 |

The app asks the reader to check vial size, concentration, diluent, premix or powder, and IV compatibility. An AP code settles none of these.

**Salts and esters are not merged.** Erythromycin base and erythromycin ethylsuccinate stay separate, and so do amoxicillin and amoxicillin/clavulanate. FDA's [Orange Book preface](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface) treats different salts and esters of one drug as different active ingredients. Approximate spelling matches are never used to call two products equivalent.

### How products are grouped: `ob_group_id`

The group is the Orange Book's own heading: ingredient, dosage form and route, strength and one A-series code. For example, `CIPROFLOXACIN HYDROCHLORIDE|TABLET;ORAL|EQ 500MG BASE|AB`. A product joins only if its application number and strength match an Orange Book row exactly. For injectables, the strength is matched as described above. A listing whose route conflicts with the Orange Book heading gets no group. That removed two azithromycin suspensions that FDA lists as "parenteral" under an oral application. 3,922 products fall in 266 groups.

It is null when the product is unrated or discontinued, when rows conflict, or when a row lists several codes such as `AB1,AB2`. Then no comparison is made.

> **Correction.** Version 5 grouped products by FDA's free-text name and dosage form, so "TABLET" and "TABLET, FILM COATED" fell apart. It called 74 products the only one of their kind. The Orange Book contradicted all 74, and for 69 our own index already held another labeler. Versions 6 and 7 make no such claim. Where our index holds no other labeler but the Orange Book lists other applications, `orange_book_other_applications` gives the count. That applies to eight products.

### Options that share a source

Several labels can lead back to one application or one factory. The data shows this in two ways.

**On the product: `shared_anda_labeler_count`.** It counts the labelers here that sell a product's exact FDA application.

| Application | Drug | Labelers | Linked sites |
|---|---|---:|---|
| `ANDA-065523` | Piperacillin/tazobactam | 4 | **One**: Istituto Biochimico Italiano, FEI 3002807242 |
| `ANDA-065441` | Cefepime | 4 | Three, one of them for Fresenius Kabi's label and two unconfirmed address matches for others. Sagent's two products have none |

A hospital that holds contracts with all four labelers of the first one still depends on one linked plant.

**On the options.** For each list of options we count the distinct applications (ANDAs) and the distinct linked establishments, and warn when either count is one. For 605 of the 876 products with an option, every option links to a single establishment.

This is a description, not a supply-independence score. Two sites could still share an ingredient supplier or an owner, and a link does not always mean manufacture. Confirm capacity with the supplier before counting two labels as two sources.

### No option listed

**An empty list is not proof of sole sourcing.** It can also mean the product:

- has a code other than AB or AP
- has equivalents only under its own FDA application
- has no code we could match
- already holds the top documentation tier
- has equivalents that are no better documented
- has equivalents linked to a site with an EPA flag, a hotspot location, a pollution board order or an unconfirmed address

WHO asks adopters to assess whether added criteria could disturb supply chains or raise prices unacceptably (Section 6.1, p. 40). RxFootprint applies that caution to every product with no option: *Preserve supply — escalate evidence at contract renewal.* Check shortage status separately.

**Never stop, skip or change a prescribed medicine without consulting a clinician or pharmacist.**

## 6. EPA discharge monitoring records

### How a site is matched

121 US sites have an EPA record, and 36 of them pass our flag threshold. Of the 76 US sites linked to an antibiotic, 64 have a record.

- **80 were matched by rule** with the same firm, street, city, state and ZIP.
- **41 were matched by hand, new in version 8.** EPA often shows a former occupant's name, so the rule missed them. Each has a permit record, under the same EPA registry ID, that names the FDA firm at the FDA address.

**Read the note beside the counts.** 24 records carry `epa_caveat_note`, which the app shows next to the figures. For example:

| Site | What the counts hide |
|---|---|
| Cerovene | "3 formal actions" and $2,500 are one hazardous waste case, $1,250, recorded in two EPA systems |
| Alcon Research, Fort Worth | EPA's records name Alcon Laboratories, on the same campus. It is the same company family and not the same legal entity |
| Baxter, Round Lake | The flag rests only on three quarters, exactly at our threshold |
| AbbVie, North Chicago | The registry record covers a campus that also holds Abbott and Hospira records |

### What the flag means

EPA's ECHO flag says a facility had compliance trouble. It does not say what kind. For the 36 flagged US facilities we also read their permit reports under the National Pollutant Discharge Elimination System (NPDES), called discharge monitoring reports (DMRs). Three outcomes are kept apart:

| Outcome | EPA field | What it means |
|---|---|---|
| **Numeric exceedance** | `ViolationCode` `E90` | A reported value broke an enforceable limit |
| **Overdue report** | `D80` or `D90` | A required report was not received. No conclusion about the water |
| **Action level** | `LimitTypeCode` `ALR` | A value passed an alert level. EPA does not record it as a violation |

Each violation is counted once, by its `NPDESViolationId`. If EPA returns two different rows of equal rank for one event, or a value that is not a finite number, the build stops rather than choose. The current data has neither.

**Most flagged sites have nothing to review.** Only 9 of the 36 returned any discharge report rows, 11,841 in all. Seventeen had no NPDES permit in EPA's facility report, and ten had a permit but no rows. For those 27, a count of zero means *no data*, not *no violations*.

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

All reported compliance is assessed in receiving waters, after possible dilution. RxFootprint separately labels whether each company's evidence is public, partly public, shared only with the Benchmark, historical, general environmental reporting only, or not found. Reporting only to the Benchmark earns no public disclosure tier.

### 44 companies, two kinds of review

| | Companies | Basis |
|---|---:|---|
| `amr_benchmark_2026_assessed: true` | 14 | The Access to Medicine Foundation's AMR Benchmark. **Lupin and Dr. Reddy's rest on its 2018 edition** |
| `false`, new in version 8 | 30 | The company's own published reports. 23 publish general environmental reports only (`general_esg_only`), and for 7 we found none |

**0 of the 30 publish results against antibiotic limits** in what we read. That does not prove none exist. Some reports were read only in part, and Qilu's 2025 report could not be opened. Each entry says so.

- **A zero liquid discharge (ZLD) claim is a company statement.** Eleven of the 30 make one. It never shows that an antibiotic limit is met. Glenmark's report contradicts itself on how many plants it covers.
- **Read which sites a claim leaves out** (`facility_coverage_note`). Alembic's "0ppb" statement covers active ingredient units only, not its Panelav formulation site. Gland claims ZLD at Pashamylaram, not at Dundigal.
- **Owners change.** J. B. Chemicals merged into Torrent Pharmaceuticals on 8 July 2026, so its last ZLD claim comes from a company that no longer exists.

### What earns `company_disclosed`

**The company itself must publish compliance results against antibiotic limits**, such as the number of sites or products that meet them. A buyer can check a published count. A method, a policy or a confidential report cannot be checked.

| Company | Reporting | Credited? |
|---|---|---|
| Aurobindo, Cipla, GSK, Sandoz, Shionogi, Teva | Publish results. Some leave out suppliers | **Yes** |
| Fresenius Kabi, Viatris | Publish a mass balance method, but no compliance level | No, since version 7 |
| Pfizer | Says it adopted the industry standard. We found no method or results | No, since version 7 |
| Sun Pharma, Hikma | Reported to the Benchmark in confidence (`benchmark_only`) | No |
| Lupin, Dr. Reddy's | Historical assessments only | No |
| Alkem | None found | No |
| The 30 judged on their own reports | General reports, or none found | No |

This applies to the company, never to a site or product. The channel names can mislead: Fresenius Kabi and Viatris are still `partial_public`, because a method is public. `public_quantitative_reporting` is the field that decides the tier.

### Subsidiaries

A site registered under a subsidiary's name counts under its parent only where we hold a public source for the ownership. Version 7 added four:

| Registered name | Parent | Source |
|---|---|---|
| Novel Laboratories | Lupin | [Lupin, acquisition of GAVIS and Novel, 2016](https://www.lupin.com/media/press-releases/lupin-completes-its-acquisition-of-gavis/) |
| InvaGen Pharmaceuticals | Cipla | [Acquisition of InvaGen and Exelan, 2016](https://www.biospace.com/cipla-completes-acquisition-of-generic-businesses-in-us) |
| Pharmacia & Upjohn | Pfizer | [Pfizer 2023 Form 10-K, Exhibit 21](https://www.sec.gov/Archives/edgar/data/78003/000007800324000039/pfe-exh21x12312023x10k.htm) |
| West-Ward | Hikma | [Hikma renaming of West-Ward, 2018](https://hikma.com/news/west-ward-pharmaceuticals-now-hikma-in-the-us-as-part-of-global-rebranding) |

Version 8 added more, each with its source in `ownership_source`. A mapping can raise or lower what we say about a site. It never creates a product link.

**Ownership is not disclosure.** Five subsidiaries belong to a parent that publishes results, but nothing we read says those results cover them: Watson Pharma (Teva), Fougera (Sandoz), Medispray (Cipla), and Aurovitas Pharma Taizhou and Auro Peptides (Aurobindo). They carry `parent_disclosure_unconfirmed`, earn no `company_disclosed` tier, and the page says "Parent ownership only".

### EU pollutant register archive

For 14 European sites we show the last figures in the European Pollutant Release and Transfer Register (E-PRTR), from version 4 of the European Environment Agency's (EEA) data. We matched each by hand on name, street, city and postal code.

> **Historical archive (2007–2019). Tracks general industrial pollutants only; no antibiotic APIs are reported in E-PRTR.**

It lists substances such as nitrogen, organic carbon and chlorides, above a reporting threshold. An empty list means nothing was reported above the threshold. It is not a zero. The archive sets no tier, flag or option. We used an [archived copy](https://web.archive.org/web/20241107235200/https://www.eea.europa.eu/data-and-maps/data/industrial-reporting-under-the-industrial-3/user-friendly-tables-in-excel-1/industrial-reporting-db-excel-extracts/download). *European Environment Agency, CC BY 4.0.*

**Newer years exist but could not be read.** The EEA's catalogue lists version 16, covering 2007–2024. On 26 December 2026 at 18:12 UTC we rechecked `discodata.eea.europa.eu`, `industry.eea.europa.eu` and `sdi.eea.europa.eu`, which serve that data. All three returned HTTP 503 with the notice "Temporary disruption to European Environment Agency online services". So the archive is unchanged and holds nothing for 2020–2024. That is a gap in what we could read, not a sign that nothing was reported.

### Where wastewater goes

For nine sites, a public document names the plant that receives the wastewater. Five are the Polepally units in [Section 11](#11-indian-pollution-board-orders). The other four are new in version 8: a shared plant at Baddi, India (Zydus, 2021 data), and industrial park or municipal plants for CSPC Ouyi in Shijiazhuang and two Qilu sites in Jinan, China. The document for Qilu Antibiotics dates from January 2016, and its current routing is unconfirmed. Routing says nothing about what the water contains.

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

- **Partial market.** The search index holds 5,235 products: 4,471 active prescription antibiotics in FDA's directory and a set of common generics. ProPublica's data excludes brand-name and over-the-counter drugs, so many of the 642 unlinked antibiotics have only their FDA listing and label.
- **Labels change.** Declarations are as of each label's effective date. DailyMed carries what companies submit, and FDA may not have verified it.
- **Dated links.** ProPublica's file was last updated in November 2025. Sites change owners and move production.
- **US-centred compliance data.** EPA records cover US facilities. No match means unknown, not compliant.
- **EPA flags are an editorial screen.** A flag means formal action in five years, current significant noncompliance, or at least three of twelve quarters in noncompliance under one water or waste program. These thresholds are ours.
- **Hand-reviewed evidence ages.** Certificates, Indian orders and company reports were checked on 25 and 26 December 2026. Rebuilding the bulk data does not recheck them, and a certificate can expire or be withdrawn in between.
- **Name and address matching can miss or misjoin** companies and sites.
- **Regional markers and factory coordinates are approximate.** Only 135 of 995 factories have registry-reported coordinates (121 EPA ECHO, 14 historical EU E-PRTR); 634 use street, postal or locality proxies and 226 stay unlocated. No human field verification took place. See [Section 15](#15-factory-coordinates-and-map-precision) and the [geocoding audit](geocoding-audit.md).
- **No external practitioner has validated the tool yet.** See the [validation protocol](practitioner-validation-protocol.md).

### Licensing

**The code and the data are licensed separately.** The root [`LICENSE`](../LICENSE) puts `pipeline/`, `web/src/`, `scripts/` and `tests/` under the MIT License. It does not cover data. Each published file mixes facts from several sources, and [`datapackage.json`](../web/public/data/datapackage.json) lists the terms for each file. Where several apply to one file, meet all of them.

| Source | Terms | Commercial use |
|---|---|---|
| FDA, DailyMed, EPA, US Census and CMS | US government works, generally public domain. Label text may carry separate rights | Generally yes |
| Natural Earth (`web/public/geo/world-50m.json`) | Public domain | Yes |
| GeoNames (`cities1000`, postal codes) | [CC BY 4.0](https://www.geonames.org/): attribute GeoNames. Selected places and postal means | Yes, with attribution |
| OpenStreetMap & OpenFreeMap | [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Selected reviewed locations and runtime street tiles on `/map` | Under ODbL 1.0 |
| India Post GIS PIN boundaries & offices | Sourced from `data.gov.in` via DataMeet and [Purushottam Mohanty](https://github.com/purushottammohanty/indiapost-gis). Mirror specifies no separate licence | Check upstream terms |
| Ordnance Survey Ireland 2024 boundary via geoBoundaries | [CC BY 4.0](https://www.geoboundaries.org/api/current/gbOpen/IRL/ADM0/). Used to check two coastal Irish coordinates | Yes, with attribution |
| ProPublica `rx-inspector-data` | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): credit ProPublica, link to [Rx Inspector](https://projects.propublica.org/rx-inspector/), and note changes | No |
| WHO 2024 guidance, Annex 1 | [CC BY-NC-SA 3.0 IGO](https://creativecommons.org/licenses/by-nc-sa/3.0/igo/): attribution, and share adaptations alike. WHO has not endorsed this work | No |
| AMRIA PNEC table | **All rights reserved.** Referenced for noncommercial research, with a link | Needs AMRIA's permission, and so does redistribution |
| BSI certificate records | Rights reserved by BSI. Facts on a small reviewed set, each linked | Ask BSI |
| Access to Medicine Foundation AMR Benchmark | The Foundation's terms. Short factual summaries with links | Ask the Foundation |
| EEA Industrial Reporting (E-PRTR) v4 archive | [CC BY 4.0](https://www.eea.europa.eu/en/legal-notice): attribute the EEA. Extract for 14 sites | Yes, with attribution |
| Kneis et al. (2025), *The ISME Journal* | [CC BY 4.0](https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/). Four ingredients, in `canada/drugs.json` only | Yes, with attribution |
| Company sustainability reports | Rights reserved by each company. Short summaries and a few quotations, linked | Ask the company |
| Indian tribunal filing, and Indian and Chinese environmental documents | Facts summarized and linked. The documents are not redistributed | Not assessed |
| Health Canada Drug Product Database | [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada), with attribution | Yes |
| Health Canada Critical and Vulnerable Drug List | A web page, under [Canada.ca terms](https://www.canada.ca/en/transparency/terms.html). **Not** under the Open Government Licence | Needs permission |

`pnec_table.json` holds two sources under different terms. Fields named `who_*` are WHO's. Fields named `amria_*`, `pnec_env_ng_l`, `pnec_mic_ng_l` and `lowest_pnec_ng_l` hold AMRIA values.

**The combined datasets are not cleared for commercial use.** Ask each rights holder first.

**The ProPublica limit covers more than its own columns.** Its file supplies 47,703 of the 48,725 factory links, and decides which common generics are in the index. Adding FDA listings and DailyMed evidence does not make the dataset independent of it. A commercial user, which may include a purchasing group, needs to settle rights with ProPublica, WHO and AMRIA first. Hospital or nonprofit status does not by itself answer the question. This is a description, not legal advice.

### A build without ProPublica, WHO, AMRIA or BSI data

`python3 pipeline/build_data.py --fda-only --out <DIR>` writes a separate dataset from FDA, DailyMed, EPA, US Census (coordinates) and CMS Medicaid inputs only. It never opens the ProPublica file, and leaves out GeoNames and OpenStreetMap coordinates (38 FEIs absent from the full snapshot stay unlocated). Factory links come from label declarations instead.

| | Main dataset | `--fda-only` |
|---|---:|---:|
| Searchable products | 5,235 | 3,707, all antibiotics |
| Antibiotics linked to a site | 3,829 | 2,989 |
| Of those, by unconfirmed label text only | 188 | 133 |
| Product–factory links | 48,725 | 4,421 |
| Links from ProPublica | 47,703 | 0 |
| Sites | 995 | 268 |
| Products with a certified link | 79 | 0 |
| Antibiotics with Medicaid volume | 1,531 | 1,291 |
| Indian orders | 5 sites | None |
| PNEC targets, company reporting, study regions | Yes | None |
| Products with a more-documented option | 876 | 0 |

This removes the noncommercial sources. **It is not legal clearance.** Text inside public label records may carry separate rights, so take your own advice before selling anything built on it. Two more limits:

- **The count depends on the label cache.** The run above, on 26 December 2026 with version 8.0.2, read cached labels only and had 3,039 of the 3,040 label sets it asks for. The main build had fetched them earlier, using ProPublica links to decide what to fetch first. No ProPublica row is in the output. For a fully independent run, start with an empty `pipeline/.cache/spl/`. The count may differ.
- **718 of its products have no linked site.** A link needs a label declaration that resolves to one FDA establishment. The rest are listed as `unlinked_fda_listed`.

**The web app never reports a missing source as an empty search.** It reads `build_mode` from `meta.json`. In this mode a banner names the missing sources on every page. Certification, company reporting, discharge targets, study regions and options read "not checked" in the lookup, audit, CSV, P&T brief and letters. If `meta.json` cannot be read, the audit offers no report, brief or letter.

To report an error, include the NDC or FEI, the exact words, and a link to a better source.

## 10. Primary sources

All were retrieved or reviewed on **25 December 2026**. "Edition" is the source's own date where it states one.

### Drug, factory and regulatory data

| Source | Edition | Used for |
|---|---|---|
| [ProPublica Rx Inspector, `ndc_fei.csv`](https://raw.githubusercontent.com/propublica/rx-inspector-data/main/ndc_fei.csv) ([README](https://github.com/propublica/rx-inspector-data)) | Last updated November 2025 | 47,705 source rows linking 39,008 distinct NDCs to factories, `api_mfr`. Two are left out, because FDA now lists those codes under a new application |
| [FDA NDC Directory via openFDA](https://download.open.fda.gov/drug/ndc/drug-ndc-0001-of-0001.json.zip) | Current file | Product names, forms, strengths |
| [FDA DECRS](https://www.accessdata.fda.gov/cder/drls_reg.zip) | Current file | Addresses and registered operations, 949 sites |
| [FDA Orange Book](https://www.fda.gov/media/76860/download) | Current file | Equivalence codes and `ob_group_id` |
| [DailyMed web services](https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm), SPL XML by `SETID` | Version and effective date stored per label | Declared establishments and operations |
| [FDA business operation codes](https://www.fda.gov/industry/structured-product-labeling-resources/business-operation) | Current page | Meaning of `C82401`, `C43360` and the rest |
| [21 CFR 207.49](https://www.law.cornell.edu/cfr/text/21/207.49), [207.77](https://www.law.cornell.edu/cfr/text/21/207.77) and [207.81](https://www.law.cornell.edu/cfr/text/21/207.81) | Current text | What is submitted, what it means and what is disclosed |
| [US EPA ECHO query](https://echodata.epa.gov/echo/echo_rest_services.get_facilities?p_ncs=325411,325412&output=JSON), NAICS 325411 and 325412 | Live service | US facility compliance |
| US EPA ECHO facility report (`dfr_rest_services.get_dfr`) and effluent chart (`eff_rest_services.get_effluent_chart`), with [EPA's guide](https://echo.epa.gov/help/reports/effluent-charts-help) | Live service | Permits and discharge monitoring events |
| [WHO Prequalification, finished products](https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products/export?page&_format=csv) | Live export | Listing counts by applicant only |
| [CMS Medicaid State Drug Utilization Data 2025](https://download.medicaid.gov/data/sdud2025_updated11242026.csv) | File modified 7 December 2026, retrieved 26 December 2026 | National outpatient prescriptions and pre-rebate spend |
| [TSPCB report in NGT O.A. 24/2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) | 11 October 2023 | Five Polepally orders and wastewater routing |
| [NGT Southern Zone cause list](https://www.greentribunal.gov.in/sites/default/files/cause_list_documents/Cause%20list%2019.08.2026.pdf) | 19 August 2026 | That O.A. 24/2023 was listed for final hearing |
| [EEA E-PRTR v4 archive](https://web.archive.org/web/20241107235200/https://www.eea.europa.eu/data-and-maps/data/industrial-reporting-under-the-industrial-3/user-friendly-tables-in-excel-1/industrial-reporting-db-excel-extracts/download) | March 2021, covering 2007–2019 | General pollutants at 14 European sites |
| [Ministry affidavit in NGT O.A. 24/2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/OA%20No.%2024%20of%202023%20Additional%20Affidavit%20of%20R-1.pdf) | 5 November 2025 | Unit addresses, and that the later case was still being heard then |
| [Supreme Court of India, Diary No. 25732/2022](https://api.sci.gov.in/supremecourt/2022/25732/25732_2022_7_9_39015_Order_17-Oct-2022.pdf) | 17 October 2022 | Stay of the tribunal's draft-limit order |
| [ClinCalc DrugStats](https://clincalc.com/DrugStats/Top300Drugs.aspx) | 2024 MEPS | Choosing common comparison drugs |
| [US Census Batch Geocoder](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) & [2022 state polygons](https://github.com/uscensusbureau/citysdk/blob/master/v2/GeoJSON/500k/2022/state.json) | `Public_AR_Current` / 2022 500k | 158 US street interpolations and US/PR polygon validation |
| [GeoNames](https://www.geonames.org/) (`cities1000`, postal files) | Retrieved 26 December 2026 (CC BY 4.0) | 294 postal means, 77 city centroids and reviewed locality lookups |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) & [OpenFreeMap](https://openfreemap.org/) | Reviewed 26 December 2026 (ODbL 1.0) | Selected reviewed facility/locality points and runtime Positron street tiles on `/map` |
| [Natural Earth](https://www.naturalearthdata.com/) (`1:10m` & `1:50m`) | Public domain | Country validation polygons (`1:10m`) and bundled `/map` globe geometry (`1:50m`) |
| [India Post PIN boundaries & offices](https://www.data.gov.in/catalog/all-india-pincode-boundary-geo-json) ([cleaned GIS mirror](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean)) | Retrieved 26 December 2026 | Indian PIN polygon corroboration and reviewed post-office locality proxies |
| [Ordnance Survey Ireland 2024 via geoBoundaries](https://www.geoboundaries.org/api/current/gbOpen/IRL/ADM0/) | 2024 (CC BY 4.0) | Coastal boundary check for two Ringaskiddy, Ireland registrations |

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
| Company reports | Public reporting by 30 companies. Each `report_url` is in [`companies.json`](../web/public/data/companies.json) |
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
10. Kneis D, et al. Ecology-based approach to predict no-effect antibiotic concentrations for minimizing environmental selection of resistance. *The ISME Journal*. 2025. [doi:10.1093/ismejo/wraf172](https://doi.org/10.1093/ismejo/wraf172), [PMC12395333](https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/). CC BY 4.0.

## 11. Indian pollution board orders

Five factories in the Polepally special economic zone, Telangana, carry an order from the Telangana State Pollution Control Board (TSPCB). We matched each by hand to its FDA registration, on company name and survey or plot numbers. The source is the Board's 92-page [report of 11 October 2023](https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf) to the National Green Tribunal (NGT), O.A. 24/2023.

> **These are permit and consent breaches, not antibiotic effluent measurements.** The joint committee found *partial* non-compliance with consent conditions and Board directions. It saw no treated or untreated effluent leaving any unit. The filing contains no antibiotic concentration.

Each unit was charged ₹18.25 lakh (₹1,825,000) on 5 January 2021, for 365 days. The tribunal directed recovery on 15 January 2021 (O.A. 189/2019).

| Unit (FEI) | Wastewater goes to | Payment | Indexed products linked |
|---|---|---|---:|
| Aurobindo Pharma, Unit VII (3007373532) | PETL, Patancheru | **Filing contradicts itself** | 160 (139 antibiotics) |
| APL Healthcare (3011255967) | PETL, Patancheru | Reported paid | 83 (79 antibiotics) |
| Eugia SEZ, formerly Aurobindo Unit XVI (3011905047) | PETL, Patancheru | Reported paid | 25 (25 antibiotics) |
| Shilpa Medicare (3009876430) | PETL, Patancheru | Reported paid | 0 |
| Amneal Oncology (3005903939) | **MANA CETP, Mallapur** | Reported paid | 0 |

- **Unit VII.** The filing says every unit paid (p. 8 and 12). Unit VII's own table says the compensation was not deposited while the company went to the High Court (p. 75). We report both.
- **Amneal.** It sends wastewater to MANA CETP, not PETL (p. 51, 54 and 56). One older condition still names PETL (p. 54).
- **Routing is not a finding.** PETL is Patancheru Enviro Tech Ltd., a common effluent treatment plant (CETP). Knowing where wastewater is trucked says nothing about what it contains.
- **Routing is still shown.** The 2007 study sampled PETL's effluent. Version 6 put no flag on these products, because the factories are registered elsewhere. Now **all 172 of the 172 antibiotics** tied to a PETL-routed unit by ID carry `has_regulatory_order` and `hotspot_linked`. Aurobindo's public reporting no longer hides either.
- **Two fields, two meanings.** The factory's `hotspot_id` still means a registered address in a study region, and stays empty for these units. The product's `hotspot_linked` also covers routing. The audit's "Hotspot-linked" count uses the first, and the app shows the routing as its own fact.
- **Closure orders.** Shilpa and Amneal had closure orders of 27 July 2019, revoked on 29 November 2021.
- **Appeals.** Appeals 6 to 9 of 2021, by "Aurobindo Pharma Limited & others", were dismissed on 4 February 2022. The filing does not name the other appellants, so we say so for the other four units.
- **Status.** The later case, O.A. 24/2023, was listed for final hearing on 19 August 2026. We found no later final order, stay or dismissal through 24 December 2026. The tribunal did not publish a list for every date, so an order could exist that we did not find.
- **Not matched.** Two Hetero sites at the same address were left out, because the filing and FDA use different unit numbers.

**What an order changes.** It sets no tier and no EPA flag. It marks the product with `has_regulatory_order`, and it stops a site from qualifying a product as a more-documented option. In version 5, 445 products (144 antibiotics) were offered an option linked to one of these sites. Since version 6, none is.

## 12. Medicaid volume

Volume shows which gaps matter most. It comes from CMS [State Drug Utilization Data 2025](https://download.medicaid.gov/data/sdud2025_updated11242026.csv). We read only the national rows (`State = XX`), because adding the state rows would count each prescription twice. Fee-for-service and managed care are added together, across quarters and package sizes, for each exact product NDC.

| Indexed antibiotics, 2025 | Value |
|---|---:|
| NDCs with volume | 1,531 of 4,471 |
| Prescriptions | 57,318,158 |
| Reimbursed, before rebates | $1.705 billion |
| Undisclosed, factory only | **68.0%** ($1.416 billion) |
| Undisclosed, with the labeler's reporting counted | **54.0%** |
| Prescriptions for a product with a documented API site | 2.1% |

**Two shares, because they answer different questions.** Both include products with no linked site, which are 7.6% of prescriptions.

- **Factory only** (`undisclosed_rx_share_factory_only_pct`): no linked site has a matching certificate or belongs to a company that publishes compliance results. This follows the evidence about who made the drug.
- **With labeler** (`undisclosed_rx_share_with_labeler_pct`): the company on the label does not publish results either. A labeler's reporting does not show who made the product, so this share gives the benefit of the doubt.

Version 6 gave 66.7%. The factory-only figure rose with the stricter bar for company reporting, even though more products now link to a site. Volume is concentrated: 39 NDCs account for half of all prescriptions, and 100 NDCs for 73.5%.

**What it is not:**

- **Not hospital spending.** It covers Medicaid outpatient drugs, so inpatient use is missing and injectables look small.
- **Not net cost.** Rebates are not deducted.
- **Not the whole market.** Medicare, commercial and cash prescriptions are missing.
- **Not zero when blank.** CMS withholds small counts, so a missing value is unknown. Two products that share a billing code also get none.
- **Not evidence about a site.** It never changes a tier.

## 13. Canada methodology and sources

**No public Canadian record we found names the factory for a DIN.** The `/canada` page reports that gap and helps a hospital ask about it. It links no DIN to a factory, certificate or pollution source.

Two kinds of context stand in panels of their own, apart from the DIN record:

- **Corporate-level reporting.** For 247 DINs, the DIN owner's name matches one of 13 owners tied to a company in our list. The page shows that company's reporting channel and says it **does not identify this DIN's factory**.
- **Research values.** [Five DINs](#research-values-for-four-ingredients) have a published target where WHO and AMRIA list none.

### Which products are included

- **Source:** Health Canada's Drug Product Database extract, [`allfiles.zip`](https://www.canada.ca/content/dam/hc-sc/documents/services/drug-product-database/allfiles.zip), dated 1 December 2026. *Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).*
- **Rule:** human products whose current status is Marketed, and which have an ATC J01 code, a tuberculosis code (J04) or an ingredient in our PNEC table. That gives 569 DINs from 69 DIN owners. Version 7 added the tuberculosis group, because most of its drugs have no PNEC.
- **Discharge targets:** ingredient names are matched whole, after removing salt names and applying reviewed spellings. Of 455 J01 products, 445 (97.8%) match. No target is guessed for the other 10.
- **DIN owner:** the company named in the DPD. It is often an importer or brand owner, so we never call it the manufacturer.

### Research values for four ingredients

WHO and AMRIA list no target for dalbavancin, delafloxacin, rifabutin or pyrazinamide. For these we show a resistance value from [Kneis et al. (2025)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/), in `literature_pnec`. It covers five DINs.

> Derived via Kneis et al. (2025) conversion factor 0.004 (equal to dividing by 250); does not use an assessment factor and is not directly comparable to WHO 2024 or AMRIA targets.

| Ingredient | Resistance value | Certainty |
|---|---:|---|
| Dalbavancin | 4.4 ng/L | 23 species |
| Delafloxacin (2 DINs) | 0.94 ng/L | 29 species. The lowest value was extrapolated |
| Rifabutin | 17 ng/L | **High uncertainty.** 2 organisms, counted as 1 valid species |
| Pyrazinamide | 1,100 ng/L | **High uncertainty.** 1 organism, *M. tuberculosis* |

These values never enter the PNEC table, the scale beside it, a letter or the US pages.

### Critical and Vulnerable Drug List

Health Canada's [list](https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/drug-shortages/critical-vulnerable-list.html), modified 13 April 2026, names ingredients and routes, not DINs. We flag a DIN only when its exact set of active ingredients and its route group (oral or parenteral) match an entry. A combination matches only an entry for that combination. This flags 225 DINs. It is our match, not Health Canada's, and a listing does not mean a current shortage.

**Not being on the list does not mean safe to disrupt.** For **126** DINs, only one DIN owner markets that set of ingredients at that strength, form and route in our index (`sole_din_owner_in_group`). Of those, 93 are not on Health Canada's list. PDP-Pyrazinamide (`00618810`) is on it. Mycobutin (`02063786`, rifabutin) is not. The count covers DIN owners, not the makers behind them. It uses Health Canada's own names, so it can overstate independence: Taro and Sun Pharma Canada are now one company, and Auro and Eugia share a parent.

### Where the factory names are kept

| Record | What it holds | Public by DIN? |
|---|---|---|
| [Certified Product Information Document (CPID)](https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/applications-submissions/templates/certified-product-information-document-chemical-entities-cpid-applications-submissions-drug-products.html) | Section 2.3.S.2.1 names the active ingredient makers. Section 2.3.P.3.1 names the finished-dose makers | No |
| [Foreign building annexes](https://www.canada.ca/en/health-canada/services/drugs-health-products/compliance-enforcement/good-manufacturing-practices/guidance-documents/guidance-evidence-demonstrate-drug-compliance-foreign-sites-0080/listing-foreign-buildings-del.html) of a Drug Establishment Licence (DEL) | Foreign sites an importer uses, for finished products and for active ingredients | No |
| [Drug and Health Product Inspections Database](https://www.canada.ca/en/health-canada/services/inspecting-monitoring-drug-health-products/drug-health-product-inspections.html) | Inspections and licensed establishments. Health Canada's page, dated 18 December 2026, says it is temporarily offline for cybersecurity reasons | No |

The letters, the follow-up register and the RFP insert ask for the first two records by section number.

**The RFP insert is worth 10 points:** sites 2, licence annex 2, effluent verification 4, change notice and audit 2. The questions are rated criteria, not pass or fail, and no remedy may interrupt supply. It is our draft. No purchasing group has endorsed it.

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

## 14. Falsifiability and empirical validation agenda

Everything above tests whether RxFootprint repeats its sources correctly. **None of it tests whether public documentation means cleaner wastewater.** No one has shown that here. This section says what would.

**Status: a proposed design.** No study has been registered, funded or started, and no sample has been taken. The protocol must be registered in public before the first sample.

### The hypothesis

> **H1.** Factories with public, product-level wastewater documentation discharge lower antibiotic concentrations, before dilution, than they did without it, and lower than comparable factories without it.
>
> **H0.** Documentation makes no difference to the concentration before dilution.

RxFootprint is useful as an *accountability* tool even if H0 is true, because a buyer still learns whom to ask. It would then be wrong to use the tiers as any kind of environmental proxy. The app already refuses to say "cleaner", and it must keep refusing unless H1 survives a test.

### What our own data cannot tell us

The records we hold point, if anywhere, the other way. Among the 253 sites tied by ID to an indexed antibiotic:

| Site's company | Sites | With an EPA flag or an Indian order | Share |
|---|---:|---:|---:|
| Publishes compliance results | 16 | 4 | 25% |
| Reviewed against the Benchmark, but publishes none | 36 | 7 | 19% |
| Judged on its own reports. None publishes results | 57 | 3 | 5% |
| Belongs to a parent that publishes, coverage unconfirmed | 2 | 0 | 0% |
| Not among the 44 we review | 142 | 5 | 4% |

**This is a description, not a test.** The counts are tiny. The likely reason is that larger, better documented firms attract more regulatory scrutiny, and that we look hardest where records exist. The shares also move with our matching: version 8 found 42 more EPA records, and the flagged count rose with them. EPA records cover only US sites, and the Indian orders come from one filing. None of these records measures an antibiotic. The table shows why a cross-sectional comparison of public records cannot settle H1 in either direction.

### The proposed study

A before-and-after study, paired within each site, with a comparison group.

| Element | Design |
|---|---|
| **Certifying sites** | About **24** antibiotic sites that are about to be certified to the AMRIA standard for the first time |
| **Comparison sites** | Sites matched on stage, antibiotic class and country that are not seeking certification, sampled on the same calendar. They separate the effect of certification from trends over time |
| **Upstream** | The API sites that supply those finished-dose sites, sampled too. The largest loads may sit upstream, where the certificate does not reach |
| **Timing** | At least two visits before certification work starts, and two at 6 to 18 months after the certificate |
| **Visits** | **Unannounced**, inside an agreed window, during production of the target antibiotic. An independent team collects the samples, and the production log is checked afterwards |
| **Sample** | **24-hour flow-proportional composite, at the last point before dilution**. Not in receiving water, and not after a municipal plant |
| **Analysis** | **LC-MS/MS** at an accredited laboratory that is blind to site and time point, with field blanks, spikes and duplicates. The limit of quantification must be below the WHO `PNECres` |
| **Primary outcome** | Within-site change in log10 of the ratio of measured concentration to WHO `PNECres`, against the change at comparison sites |
| **Secondary outcomes** | Share of samples below `PNECres` undiluted, mass per kilogram of product, upstream against finished-dose load, and whether a site's published claim matches its measured result |

**Why about 24.** With 24 pairs, a paired t-test at a two-sided 5% level has about 80% power to detect a change of 0.6 standard deviations of the within-site difference. That covers the before-and-after comparison only. The comparison with matched sites needs its own calculation, because it has less power. The true standard deviation is unknown, so a pilot must estimate it. Smaller effects would be missed.

**Main threats:** sites that volunteer may already be cleaner, certification may follow an upgrade instead of causing it, and a site may change production when it expects a visit. Refusals must be counted and published.

### Kill criteria

Set these before the first sample. Each has a consequence.

| If this happens | Then |
|---|---|
| The study is adequately powered, and the 95% confidence interval rules out a twofold reduction | H1 is rejected for certification. RxFootprint drops "more-documented options" and the ordering of tiers, and keeps only the record of who disclosed what |
| Concentrations rise after certification, with the 95% interval above zero | As above, and the result goes at the top of every page that shows a tier |
| Sites with published "100% compliant" claims exceed `PNECres` before dilution as often as sites with no claim | `company_disclosed` stops being a separate tier |
| Upstream API sites carry most of the measured load, with no change after the finished-dose site is certified | Finished-dose certificates stop earning the top tier on their own |
| Fewer than 16 certifying sites complete both periods, or more than half refuse unannounced access | The study stops as inconclusive. That is published as no evidence for H1, never as support |
| The method cannot quantify below `PNECres` for an antibiotic | That antibiotic is left out of the primary analysis |

These thresholds are our proposal. An independent statistician and an environmental chemist should challenge them before registration. A null or adverse result is published on the same terms as a positive one.

**Smaller tests that need no site access** come first. Measure how often labelers answer the letters with a checkable document, using the register's statuses. Have a second person repeat the 100-label review. The AI pass on version 8.0.0 does not count as one. Run the [practitioner test](practitioner-validation-protocol.md). Failing any of these would also change the product.

## 15. Factory coordinates and map precision

Version 9.0.0 adds an interactive factory globe and street map at `/map` backed by [`pipeline/factory_coords.json`](../pipeline/factory_coords.json). Full rules, polygon screens and per-site audit tables are in the [geocoding audit](geocoding-audit.md).

### Precision hierarchy and coverage

Of **995** FDA-linked registrations, **769 (77.3%)** have a published coordinate and **226** stay `unlocated` (`lat: null, lng: null, geo_source: null` — never placed on a country centroid):

| Published precision | Factories | Sources | What the map can show |
|---|---:|---|---|
| `facility_reported` | 135 | 121 US EPA ECHO FRS (`FacLat`/`FacLong`) + 14 historical EU E-PRTR (2007–2019 archive; live EEA services still returned HTTP 503 on 26 Dec 2026 18:12 UTC) | Solid dot; auto-zoom 14, cap 15. A registry point can represent a large complex |
| `street` | 171 | 158 US Census `Public_AR_Current` (153 exact + 5 locked non-exact in `census_review.json`) + 13 reviewed street/campus points | Solid dot; auto-zoom 14, cap 15. Street interpolation or campus center, never rooftop |
| `postal_or_city` | 463 | 294 GeoNames postal means + 77 GeoNames cities + 92 reviewed localities (hotspot, BSI, NGT sites and 28 shared Indian industrial localities in `HUBS` covering 55 registrations) | Hollow ring + measured p90 uncertainty disc at zoom 8+; auto-zoom 9, cap 11 (postal) or 9 (city/locality) |
| `unlocated` | 226 | 46 inactive registrations with no address + 180 active registrations with unresolved, conflicting or uncorroborated locations | Listed in the rail, never pinned on the map |

### Safeguards and Indian industrial districts

- **Address fingerprint invalidation:** every entry in `pipeline/factory_coords.json` is pinned to the SHA-256 of the compact UTF-8 JSON array `[name, registered_address, country]`. An expired registration or changed address suppresses the point and increments `stale_count` or `missing_count`.
- **Boundary and India Post PIN corroboration:** every point passes its country or US/Puerto Rico state polygon (`Natural Earth 1:10m`, `US Census 2022 500k`, plus `Ordnance Survey Ireland 2024` via geoBoundaries for two coastal Ringaskiddy sites). Every Indian point must also fall inside its registered India Post PIN polygon (or within 5 km of a boundary vertex).
- **Indian district names and `HUBS`:** FDA registrations often put the district name (such as Ahmedabad) in the city field while industrial estates sit 18–44 km outside downtown, and several GeoNames Indian postal records are displaced 18–43 km outside their own PIN polygons. When a compact Indian postal cluster falls strictly inside its registered PIN polygon, a district town >25 km away no longer rejects it; merged Daman Union Territory names are normalized; and 28 reviewed Indian localities (`HUBS` in `pipeline/geocode.py`) cover 55 registrations after GeoNames fails, requiring matching locality name, PIN and state. This maps **20 of 24** Ahmedabad registrations while leaving four honestly unlocated (`3003157498`, `3013353854`, `3008449456`, `3005029956`).

### Accuracy audit (AI-assisted desk check)

An AI-assisted desk audit compared **60 mapped factories** (including 27 Indian registrations) against independent references (`pipeline/geocode_audit.json`, details in [geocoding-audit.md](geocoding-audit.md)):

| Method group | n | Median discrepancy | 90th percentile (p90) |
|---|---:|---:|---:|
| `facility_reported` | 16 | 0.128 km | 0.438 km |
| `street` | 12 | 0.155 km | 0.410 km |
| `postal` | 16 | 2.778 km | 7.480 km |
| `city` | 16 | 2.211 km | 6.214 km |

A separate 15-site desk consistency check of the newly added reviewed Indian industrial localities found a median discrepancy of **1.29 km** (max **2.14 km**). That check is separate from the 60-site sample. **No human field verification took place**, and a coordinate never identifies an outfall or establishes environmental exposure.

### Privacy and CSP isolation on `/map`

`/map` renders a 3D globe at zoom `0–5` from bundled local Natural Earth 50m geometry (`/geo/world-50m.json`), making zero third-party network requests until the reader zooms past zoom 5. Past zoom 5, MapLibre GL JS `6.23.1` requests keyless Positron vector street tiles from `https://tiles.openfreemap.org` using a self-hosted CSP worker (`/maplibre-gl-csp-worker.js`, zero `blob:` workers). Typed search filters use `#` URL hashes and stay in the browser; OpenFreeMap receives viewport tile coordinates only. To keep RxFootprint's browser-only privacy guarantee intact on `/audit` and every other route, `web/next.config.ts` scopes `connect-src 'self' https://tiles.openfreemap.org; worker-src 'self'` strictly to `/map` and its worker script, while all other routes keep `connect-src 'self'; worker-src 'none'`, and links entering or leaving `/map` use plain `<a>` navigation so browser policies switch cleanly.

## 16. Everyday US prescription medicines, EPA TRI 2025, and EU water context

Version 10.0.0 expands RxFootprint from antibiotics-only to **36,632 US prescription products** (**2,136** distinct generics, covering **940 of 995** factories and **87.5%** of 2025 US Medicaid outpatient prescriptions: 636.97M of 728.30M Rx, $78.09B pre-rebate). The 35,390 factory-linked products alone cover **68.9%**. The catalog was built from linked products plus a capped set of unlinked ones, so its own linked share is not a finding.

- **Two-file lazy catalog (`search_index.json` + `everyday.json`):** `search_index.json` stays compact at `6,889,873` bytes (`5,235` products) for fast first load, and `everyday.json` encodes the remaining `31,397` everyday prescription products (including the top 600 unlinked high-Medicaid-volume Rx listings) in a lossless compact columnar format (`3,220,194` bytes raw / `535,627` bytes gz; budget `<= 6 MB` raw, `<= 750 KB` gz), appended lazily in the browser without requiring Web Workers outside `/map`.
- **Non-antibiotic separation:** BSI AMR certification, AMR Benchmark / company antibiotic reporting, WHO 2024 / AMRIA PNECs, AMR hotspot regions, and "more-documented" switching options apply strictly to `is_antibiotic: true`. Version 10.0.0 removes **228** live false non-antibiotic switching options (`indexed_with_alternative: 876 → 648`), sets `certificate_scope: "not_applicable"` and `company_reporting: "not_applicable"`, suppresses hotspot labels/colors on everyday drug traces on `/map`, and scores non-antibiotics on **3** applicable questions instead of 5.
- **Unread DailyMed labels & OTC exclusion:** DailyMed SPL XML labels have been read for **4,456 of 4,471** antibiotics (99.7%), but not yet bulk-fetched for the **31,561** linked non-antibiotic generics. Those products show `"Not checked yet"` on the page (`"Label not read"` in exports) and state that **97.6%** (`30,813 / 31,561`) lack a named API maker in ProPublica's FDA-derived file — never calling an unread label `"undisclosed"`. **56,670** active FDA `HUMAN OTC DRUG` listings are outside ProPublica's prescription factory file and are never inferred from prescription counterparts or counted as undisclosed.
- **US EPA Toxics Release Inventory (TRI) 2025:** `pipeline/tri.py` aggregates EPA's official 2025 US basic CSV bulk download (`mv_tri_basic_download/2025_US/csv`) into the committed offline snapshot `pipeline/tri_snapshot.json`, joined strictly on exact `3. FRS ID` (`12` of `121` EPA-matched US factories, `353` linked products, 56 forms, zero contact PII). On-site releases (`100,179.5 lb`: `94,657.5` air, `5,522.0` water) and POTW municipal sewage transfers (`54,391.8 lb`) are stored strictly apart from off-site transfers (`12,126,964.3 lb`, incl. recycling/energy recovery/treatment — never called "released"; `16,406.8 lb` off-site release/disposal). Figures are annual site-wide estimates, not drug-specific measurements, and never alter factory tiers or `epa_violation_flag`.
- **US & EU legal/policy references:**
  - **US:** [40 CFR 439.1(m)(1)](https://www.law.cornell.edu/cfr/text/40/439.1) excludes active anti-microbial materials from regulated process wastewater; [21 CFR 25.31](https://www.law.cornell.edu/cfr/text/21/25.31) exempts many drug approvals expected to stay below 1 ppb in water from environmental assessment.
  - **EU surface-water standards:** [Directive (EU) 2026/805](https://eur-lex.europa.eu/eli/dir/2026/805/oj/eng) (in force 11 May 2026; transposition due 22 Dec 2027; good status by 22 Dec 2039) sets surface-water quality standards for ibuprofen (`0.14 µg/L`), diclofenac (`0.04 µg/L`), carbamazepine (`2.5 µg/L`), and estradiol (`0.00018 µg/L`) — explicitly framed as EU river standards, *not* factory discharge limits or US rules.
  - **EU watch list:** [Implementing Decision (EU) 2025/439](https://eur-lex.europa.eu/eli/dec_impl/2025/439/oj/eng) (28 Feb 2025) includes metformin, fluoxetine, and propranolol (repealing Decision 2022/1307, which listed venlafaxine).
  - **EU producer-pays rule (challenged):** [Directive (EU) 2024/3019 Art. 9](https://eur-lex.europa.eu/eli/dir/2024/3019/oj/eng) requires drug and cosmetics producers to pay at least 80% of advanced sewage treatment costs (due 31 Dec 2028). On 3 September 2026, the Advocate General proposed annulling the rule (**CJEU Case C-193/25**); final judgment pending.
  - **EU pharma supply-chain gap:** [Directive (EU) 2026/2649 Arts. 23–24](https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng) (published 3 Dec 2026) requires antimicrobial environmental risk assessments to cover resistance risk across the manufacturing supply chain; no matching duty appears for other drugs.
- **River measurements & Swedish resources:** **Wilkinson et al. (2022)**, *PNAS* ([PMC8872717](https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717/), CC BY 4.0) is cited from article text only (carbamazepine 62%, metformin >50%, fluoxetine 0.1%, sertraline tested/not detected, 25.7% sites exceeded a safe level; untested drugs marked `"Not tested in this study"`). Supplementary datasets S1, S3, and S12 are NOT imported because they carry research/teaching-only terms. **Region Stockholm Janusinfo** is linked generally (`?letter=`) with one attributed quote (`"Currently, no data are available regarding environmental risk during the manufacturing phase."`), **EFPIA technical guidance** is noted as voluntary industry guidance (not independent certification), and **FASS** is linked at most once generally (no scraping or systematic deep-linking).
