# Methodology and primary sources

RxFootprint links US drug product codes to registered factories, then attaches whatever public wastewater evidence exists. It reports what the records establish and what they leave open. It holds no discharge measurements for any individual factory, and it does not score pollution.

**Data snapshot:** sources retrieved 25 December 2026. Counts here match that build. [`meta.json`](../web/public/data/meta.json) is the authority: it holds the current counts, and SHA-256 values for the bulk downloads. Build rules are in the [pipeline README](../pipeline/README.md).

## Contents

1. [Evidence and attribution rules](#1-evidence-and-attribution-rules)
2. [Certification is not WHO compliance](#2-certification-is-not-who-compliance)
3. [Two PNEC frameworks](#3-two-pnec-frameworks)
4. [Procurement basis: MQAS 2014 and WHO 2024](#4-procurement-basis-mqas-2014-and-who-2024)
5. [More-documented options and continuity of supply](#5-more-documented-options-and-continuity-of-supply)
6. [Company and regional evidence](#6-company-and-regional-evidence)
7. [Known limits](#7-known-limits)
8. [Primary sources](#8-primary-sources)

## 1. Evidence and attribution rules

### What a record can and cannot show

| Record | Establishes | Does not establish |
|---|---|---|
| ProPublica `api_mfr = TRUE` | The labeler indicated this site made only the active ingredient (API) for this NDC | The finished-dose site |
| ProPublica link with blank `api_mfr` | The site is linked to the NDC | What the site did. We show "unspecified" |
| FDA DECRS `OPERATIONS` | What the establishment is registered to do | What it did for any NDC |
| BSI certificate | The named product was certified at the named site to the AMRIA standard | Other products, stages or addresses, or any WHO level |
| Company report | What the company says across its operations | A result for one site or product |
| EPA ECHO match | US compliance history for a matched facility | Antibiotic discharge |
| Regional study | Concentrations measured in an area at a time | Which factory was responsible |
| No record found | A gap in the public evidence | Pollution or compliance |

### Product role and site capability stay separate

This is the rule most easily broken. A site registered for API manufacture may have made only the tablets for a given NDC, or neither.

ProPublica's `api_mfr` field is the only source used to name an ingredient maker. It is positive on **1,065 links covering 891 NDCs**, including **33** of the 3,018 indexed antibiotic NDCs. For every other product the API site is unresolved. Finished-dose identity is also unresolved, because no source states it for a specific NDC.

### Conflicting evidence stays visible

A product can link to several sites, and the label does not say which one made a given package. The headline tier shows the *strongest* linked site. Six independent flags sit beside it: certified, company disclosed, undisclosed, EPA flag, hotspot context and conflicting evidence.

"Conflicting" means a certificate or public company report coexists with an EPA flag or a hotspot location. This applies to **225** indexed products. In 47 of them the evidence is spread over more than one linked site. In the other 178, one site carries both.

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

### Certificates matched so far

| Certificate | Site | Named scope | Edition listed | Product links credited |
|---|---|---|---|---:|
| KM 787696 | Sandoz, Kundl, Austria | Enzymatic amoxicillin and penicillin V (API) | AMRIA 2.1, May 2025 | 32, partly documented |
| KM 797867 | Sandoz, Kundl, Austria | Amoxicillin / clavulanic acid | AMRIA 2.1, May 2025 | 25, documented |
| KM 788566 | Mylan H-12 & H-13, Waluj, India | Ciprofloxacin hydrochloride tablets, all doses | AMRIA 2.1, May 2025 | 0 |
| KM 828850 | Fresenius Kabi, Graz, Austria | Amikacin sulfate | June 2022, amended September 2022 | 0 |

A product gets credit only when its full set of active ingredients matches the certificate at the verified address.

- **Why KM 787696 is partial.** It covers an ingredient. The finished-dose stage of the capsule, tablet or liquid is not covered, and the product record does not say Kundl supplied that ingredient.
- **KM 797867.** The directory does not state dosage form or strength. RxFootprint classifies the combination as finished dose. That is our classification.
- **KM 828850.** One FDA registration covers both Graz and Werndorf. BSI lists only Hafnerstrasse 36, Graz. The FEI cannot separate them, so no product is credited. The finished-dose stage is also provisional.

**This is not a full list of certified sites.** The 2026 Benchmark says Fresenius Kabi has earned four BSI certifications. We matched one. It also reports a certificate for bedaquiline at Johnson & Johnson's Geel site, which we do not hold.

## 3. Two PNEC frameworks

A predicted no-effect concentration (PNEC) is a target below which harm is not expected. It is not a measurement. Both frameworks publish one value for resistance selection and one for ecological effects.

| | Resistance | Ecological | Source |
|---|---|---|---|
| WHO 2024 | `PNECres` | `PNECeco` | Annex 1, Table A1.1 (from p. 56) |
| AMRIA | `PNEC-MIC` | `PNEC-ENV` | Table 1 |

**How the tables were merged.** Published µg/L values are converted to ng/L with exact decimal arithmetic. WHO contributes 125 entries and AMRIA 126. The union has 134. A dash stays "not listed." One WHO entry, framycetin, has no value for either endpoint.

**Defaults.** Where no resistance value exists, both WHO (Box 3, p. 16) and AMRIA use 50 ng/L. For a missing ecological value, WHO uses the resistance PNEC if there is one, otherwise 50 ng/L (Box 4, p. 16). RxFootprint shows the missing value and labels any default.

**Edition date.** The project calls the AMRIA table "Feb 2026," after its file name and web path. The pages of the PDF read "Revision Date: 16-June-2026." Cite the revision date alongside the link.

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

## 4. Procurement basis: MQAS 2014 and WHO 2024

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

## 5. More-documented options and continuity of supply

An option is listed only if all of these hold:

- same normalized generic name, dosage form and strength
- same AB-series Orange Book code, including any suffix, and not discontinued
- *every* linked site is certified or belongs to a company with public reporting
- every linked site ranks above the original product's best site
- no linked site has an EPA flag or hotspot location

**1,198** of 3,782 indexed products have at least one. "More documented" means more public evidence. It does not mean lower emissions and is not a recommendation to switch.

**An empty list is not proof of sole sourcing.** It can also mean the product:

- has a different code, such as AP for many injectables
- has no code we could match
- already holds the top documentation tier
- has equivalents that are no better documented

WHO asks adopters to assess whether added criteria could disturb supply chains or raise prices unacceptably (Section 6.1, p. 40). RxFootprint applies that caution to every product with no option: *Preserve supply — escalate evidence at contract renewal.* Check shortage status separately.

**Never stop, skip or change a prescribed medicine without consulting a clinician or pharmacist.**

## 6. Company and regional evidence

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

Eighteen factories have a registered address in one of two regions with published measurements. **None of these findings can be attributed to a particular factory.** They are maximum or single reported values from the years shown, not current conditions.

| Study | Sampled | Water | Highest value cited |
|---|---|---|---|
| Larsson et al. 2007 | 2006 | Effluent from a treatment plant shared by many manufacturers, Patancheru | Ciprofloxacin 31 mg/L |
| Fick et al. 2009 | 2008 | Lake 2, Patancheru area | Ciprofloxacin 6.5 mg/L |
| Lübbert et al. 2017 | 2016 | Sewers, Patancheru–Bollaram industrial area | Moxifloxacin 694.1 µg/L |
| Sirsa River study 2024 | July 2021 | River water, Himachal Pradesh | Ciprofloxacin 203 µg/L |
| Panwar et al. 2025 | 2023 | None. Interviews and sales records | Not applicable |

## 7. Known limits

- **Partial market.** The search index holds 3,782 products: the 3,018 antibiotic NDCs that could be matched and a set of common generics. ProPublica's data excludes brand-name and over-the-counter drugs.
- **Dated links.** ProPublica's file was last updated in November 2025. Sites change owners and move production.
- **US-centred compliance data.** EPA records cover US facilities. No match means unknown, not compliant.
- **EPA flags are an editorial screen.** A flag means formal action in five years, current significant noncompliance, or at least three of twelve quarters in noncompliance under one water or waste program. These thresholds are ours.
- **Hand-reviewed evidence ages.** Certificates and company reports were checked on 25 December 2026. Rebuilding the bulk data does not recheck them.
- **Name and address matching can miss or misjoin** companies and sites.
- **Regional markers are approximate.** No factory coordinates are inferred.
- **No external practitioner has validated the tool yet.** See the [validation protocol](practitioner-validation-protocol.md).

**License.** ProPublica releases its data under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Reuse must be noncommercial, credit ProPublica and link to [Rx Inspector](https://projects.propublica.org/rx-inspector/).

To report an error, include the NDC or FEI, the exact words, and a link to a better source.

## 8. Primary sources

All were retrieved or reviewed on **25 December 2026**. "Edition" is the source's own date where it states one.

### Drug, factory and regulatory data

| Source | Edition | Used for |
|---|---|---|
| [ProPublica Rx Inspector, `ndc_fei.csv`](https://raw.githubusercontent.com/propublica/rx-inspector-data/main/ndc_fei.csv) ([README](https://github.com/propublica/rx-inspector-data)) | Last updated November 2025 | 47,705 NDC-to-factory links, `api_mfr` |
| [FDA NDC Directory via openFDA](https://download.open.fda.gov/drug/ndc/drug-ndc-0001-of-0001.json.zip) | Current file | Product names, forms, strengths |
| [FDA DECRS](https://www.accessdata.fda.gov/cder/drls_reg.zip) | Current file | Addresses and registered operations, 912 sites |
| [FDA Orange Book](https://www.fda.gov/media/76860/download) | Current file | Equivalence codes |
| [US EPA ECHO query](https://echodata.epa.gov/echo/echo_rest_services.get_facilities?p_ncs=325411,325412&output=JSON), NAICS 325411 and 325412 | Live service | US facility compliance |
| [WHO Prequalification, finished products](https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products/export?page&_format=csv) | Live export | Listing counts by applicant only |
| [ClinCalc DrugStats](https://clincalc.com/DrugStats/Top300Drugs.aspx) | 2024 MEPS | Choosing common comparison drugs |
| [DailyMed label 0409-7333](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=9d1f630b-e759-4395-9d01-ddc90e4fea75) | Current label | Example of an explicit API declaration |

### Standards, targets and procurement

| Source | Edition | Used for |
|---|---|---|
| WHO. [*Guidance on wastewater and solid waste management for manufacturing of antibiotics*](https://www.who.int/publications/i/item/9789240097254) ([PDF](https://iris.who.int/server/api/core/bitstreams/0786ae95-e9ba-4fb4-b6ac-94cf2cea9423/content)) | September 2024 | PNECs, Good and Stringent levels, Box 5, Section 6, Annex 6 |
| AMR Industry Alliance. [PNEC Table 1](https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf) | File named February 2026, revision date 16 June 2026 | PNEC-MIC and PNEC-ENV |
| AMR Industry Alliance. [Antibiotic Manufacturing Standard](https://www.amrindustryalliance.org/antibiotic-manufacturing-standard/) | See each certificate | Basis for BSI certification |
| WHO. [*Model quality assurance system for procurement agencies*](https://cdn.who.int/media/docs/default-source/medicines/norms-and-standards/guidelines/quality-control/trs986-annex3-who-model-quality-assurance-system-for-procurement-agencies.pdf), TRS 986, Annex 3 | 2014 | Supplier qualification context |
| Amgros. [*Introduction to environmental criteria in Nordic tenders*](https://www.lif.se/contentassets/189b260920474108ab108dc539e9a7f3/2024.04.10_environmental-criteria-in-nordic-tenders_lif.se_spe.pdf) | 10 April 2024 | Criteria A to D |

### Certificates and company reporting

| Source | Used for |
|---|---|
| BSI directory: [KM 787696](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B787696&productid=138787) | Amoxicillin and penicillin V, Kundl |
| BSI directory: [KM 797867](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B797867&productid=138788) | Amoxicillin / clavulanic acid, Kundl |
| BSI directory: [KM 788566](https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM%2B788566&productid=140846) | Ciprofloxacin tablets, Waluj |
| BSI directory: [KM 828850](https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM+828850&productid=161124) | Amikacin sulfate, Graz |
| Access to Medicine Foundation. [*2026 Antimicrobial Resistance Benchmark*](https://accesstomedicinefoundation.org/medialibrary/antimicrobial-resistance-benchmark-2026-1773667785.pdf#page=33) | Company evidence. Each report card is linked in [`companies.json`](../web/public/data/companies.json) |
| AMR Industry Alliance. [Member directory](https://www.amrindustryalliance.org/about/member-directory/) | Membership only. It never earns a disclosure tier |

### Peer-reviewed studies

1. Larsson DGJ, de Pedro C, Paxeus N. Effluent from drug manufactures contains extremely high levels of pharmaceuticals. *Journal of Hazardous Materials*. 2007;148(3):751–5. [doi:10.1016/j.jhazmat.2007.07.008](https://doi.org/10.1016/j.jhazmat.2007.07.008). The dataset links to an [open copy](https://www.pfigueiredo.org/medicamentos.pdf#page=2).
2. Fick J, et al. Contamination of surface, ground, and drinking water from pharmaceutical production. *Environmental Toxicology and Chemistry*. 2009;28(12):2522. [doi:10.1897/09-073.1](https://doi.org/10.1897/09-073.1)
3. Lübbert C, et al. Environmental pollution with antimicrobial agents from bulk drug manufacturing industries in Hyderabad, South India, is associated with dissemination of extended-spectrum beta-lactamase and carbapenemase-producing pathogens. *Infection*. 2017;45(4):479–91. [PubMed 28444620](https://pubmed.ncbi.nlm.nih.gov/28444620/)
4. Ecological and human health risk assessment of pharmaceutical compounds in the Sirsa River of Indian Himalayas. 2024. [doi:10.1016/j.envpol.2024.123668](https://doi.org/10.1016/j.envpol.2024.123668), [PubMed 38442820](https://pubmed.ncbi.nlm.nih.gov/38442820/)
5. Panwar A, et al. Mapping antibiotic pollution and tracking drivers of environmental AMR in a North Indian pharmaceutical hub. *Frontiers in Microbiology*. 2025;16. [doi:10.3389/fmicb.2025.1658029](https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2025.1658029/full)
