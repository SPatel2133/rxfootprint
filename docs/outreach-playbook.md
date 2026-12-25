# Outreach playbook

**Goal:** get specific corrections from people who can act on this evidence. Publicity comes later, if at all.

**Status:** these are drafts. Nothing here has been sent, and no organization named below has endorsed RxFootprint.

## Rules for every message

1. **Lead with one measured fact.** Take it from the current [`meta.json`](../web/public/data/meta.json), not from memory.
2. **State a limit in the same message.**
3. **Ask one question** the reader can answer in a few minutes.
4. **Never say** RxFootprint measures, proves, ranks or reduces pollution. Never call a product "cleaner."
5. **Never name a manufacturer as a polluter.** Regional studies do not identify sources.
6. **Follow up once** after ten working days, then stop.
7. **Log every reply** and publish corrections, crediting people only with permission.

Before sending, replace the bracketed fields, recheck the contact route, and confirm the demo link works without a login.

## Who to contact, and in what order

| Order | Group | Why them | Route (checked 25 December 2026) |
|---|---|---|---|
| 1 | ProPublica Rx Inspector team | They built the product-to-factory data everything here depends on, and they ask to hear from users | [FDA@propublica.org](mailto:FDA@propublica.org), listed in the [data README](https://github.com/propublica/rx-inspector-data) |
| 2 | Antimicrobial stewardship pharmacists | They can spot unsafe substitution prompts. Also the source for protocol reviewer R1 | ASHP members: the stewardship community on ASHP Connect, linked from [ASHP's stewardship page](https://www.ashp.org/pharmacy-practice/resource-centers/clinical-pharmacy-resources/infectious-diseases/antimicrobial-stewardship) (members only). Also [SIDP](https://sidp.org/Contact) |
| 3 | Amgros, for the Nordic tenders | They helped write the criteria our supplier requests cite. Source for reviewer R2 | [amgros@amgros.dk](mailto:amgros@amgros.dk) or the [contact page](https://amgros.dk/en/contact/) |
| 4 | Joakim Larsson group and CARe, University of Gothenburg | Larsson co-wrote the 2007 Patancheru study and was a lead consultant on the WHO 2024 guidance | [Staff page](https://www.gu.se/en/about/find-staff/joakimlarsson) or [CARe's Ask an expert page](https://www.gu.se/en/care/ask-an-expert) |
| 5 | Access to Medicine Foundation, AMR Benchmark | We restate their findings and could be misclassifying companies | [info@accesstomedicinefoundation.org](mailto:info@accesstomedicinefoundation.org) |
| 6 | AMR Industry Alliance and BSI | They hold the standard, the PNEC table and the certificate scope. Possible source for reviewer R3 | [info@amrindustryalliance.org](mailto:info@amrindustryalliance.org). Ask for an introduction to BSI. We did not find a public BSI address for this scheme |
| 7 | Researchers in the project poster's reference list | They study the governance gap in India directly | Corresponding author on each paper (listed below) |
| 8 | Practice Greenhealth | US and Canadian hospital sustainability network | [Contact page](https://practicegreenhealth.org/contact). It blocks automated checks, so confirm it in a browser |
| 9 | Vizient and Premier | Their contract questions reach many hospitals at once | Vizient: [Sourcing Stewardship Advisory](https://www.vizient.com/products/supply-chain-services/sourcing-stewardship-advisory). Its former Environmentally Preferred Sourcing address now redirects there. Premier: [contact form](https://premierinc.com/contact-us), asking for the EPP Advisory Council. A hospital member's introduction will work better |
| 10 | Changing Markets Foundation | They have published on antibiotic pollution and supply chains since 2016 | [contact@changingmarkets.org](mailto:contact@changingmarkets.org) |

Contact groups 1 to 4 first. Fix what they find before writing to groups 5 to 10. Approaching purchasing groups with an unreviewed tool wastes the best chance.

**Licensing check before group 9.** ProPublica releases its data under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): noncommercial use, with attribution and a link back to Rx Inspector. Hospitals and purchasing groups may need ProPublica's permission. Ask ProPublica in the first message, and do not offer a commercial pilot until it is settled.

## Templates

Each is four to six sentences plus a greeting and sign-off.

### 1. ProPublica

**Subject:** Using rx-inspector-data to trace wastewater evidence: two questions

> Hello Rx Inspector team,
>
> Your README asks researchers how the database helps their work, so here is one use. RxFootprint joins your 47,705 NDC-to-factory links to public wastewater certificates, company reporting and EPA records, and shows what stays unknown. Your `api_mfr` field was the most useful and most limiting part: it identifies an ingredient maker on 1,065 links, covering 891 NDCs, so we show the ingredient site as unresolved everywhere else. We do not measure pollution, and we do not infer a site's role from its FDA registration. Are we right to treat a blank `api_mfr` as "not stated" rather than "not an API maker"? Separately, would free use by hospitals and purchasing groups fall within your noncommercial license?
>
> Demo: [link]. Method: [link].
>
> [Name]

### 2. Stewardship pharmacists (ASHP or SIDP)

**Subject:** Can you break a formulary evidence tool?

> Hello [name],
>
> ASHP's 2026 policy position 2612 supports environmentally sustainable drug manufacturing, but a formulary list rarely shows who made a drug or what is public about its wastewater. RxFootprint checks a list of NDCs against public records inside the browser, so the list is not uploaded. In our 25-line sample formulary, 17 lines had no more-documented AB-rated option, and the tool says to preserve supply on each. It gives no clinical advice, and an empty result does not prove a drug is sole source. I am looking for one stewardship or P&T pharmacist to work through three real records without seeing our expected answers. Would you try it, or tell me which line would worry you most in a shortage?
>
> Demo: [link]. Protocol: [reviewer packet only].
>
> [Name]

*Say "SIDP" and drop the first clause when writing to SIDP.*

### 3. Amgros

**Subject:** Would these supplier questions work beside Nordic criteria A to D?

> Hello,
>
> Could you pass this to whoever works on environmental criteria for antibiotic tenders? RxFootprint is a free tool that turns gaps in public US records into supplier questions, using your published Nordic criteria A to D and WHO's 2024 guidance. For example, it asks which sites a certificate covers, whether results come from chemical analysis or mass balance, and whether they were measured before or after dilution. It relies on US product codes, so it cannot assess Nordic products, and we have not seen how suppliers answered your tenders. Which of the attached questions would a supplier find ambiguous or easy to avoid? A one-line answer would help.
>
> Sample request: [attachment]. Method: [link].
>
> [Name]

### 4. Joakim Larsson group and CARe

**Subject:** Are we misusing PNECs? A short check

> Dear Professor Larsson,
>
> RxFootprint shows WHO 2024 and AMR Industry Alliance PNECs side by side for the antibiotics in US drug records. In our merge of the two tables, 18 of 134 entries differ on at least one shared endpoint. Most gaps are small, but ciprofloxacin is 23 ng/L for resistance in WHO's table and 60 ng/L in the Alliance's. We use these only as reference targets, because we hold no discharge measurements for any factory. We cite your 2007 Patancheru study as regional evidence and attribute nothing to a named plant. Is there anything in our PNEC section you would consider misleading, especially how we explain the ciprofloxacin gap?
>
> Section: [link to methodology, section 3].
>
> [Name]

### 5. Access to Medicine Foundation

**Subject:** Please check how we restate your 2026 AMR Benchmark

> Hello Benchmark team,
>
> RxFootprint, a free public tool, cites your 2026 AMR Benchmark on antibiotic manufacturing waste. We state that 17 companies were assessed, ten report on their own sites, eight report on suppliers, and none reports meeting WHO's Stringent level before release. We also label 14 companies by whether their reporting is public, partly public, given only to the Benchmark, historical or not found. Those labels are our reading of your report cards, not your ratings, and we say that company results are not site or product results. Would someone check the attached 14-row table for errors? We will correct any row you flag.
>
> Table: [attachment from companies.json].
>
> [Name]

### 6. AMR Industry Alliance and BSI

**Subject:** Certificate scope and PNEC table date: two factual checks

> Hello,
>
> RxFootprint matches BSI Minimized Risk of AMR certificates to FDA site records, and credits a product only when the ingredient and address match. So far we have matched four certificates at three sites, which gives 57 product-to-factory links, all at Kundl. We know this is incomplete, and we state that certification to your standard is not WHO Good or Stringent. Is there a public list showing the molecule, stage, dosage form and address for every certificate? Also, your PNEC Table 1 file is named February 2026 but its pages say "Revision Date: 16-June-2026," so which date should we cite? We would welcome an introduction to the BSI scheme lead.
>
> Our certificate records: [link].
>
> [Name]

### 7. Researchers in the poster's reference list

**Subject:** Your paper on [topic], and a tool that may have the same blind spot

> Dear Dr [name],
>
> Your paper, [title], shaped a student project on who is accountable for pharmaceutical pollution. We have since built RxFootprint, which links US drug codes to factories and shows which wastewater evidence is public. It places 18 factories in the Patancheru–Bollaram and Baddi study regions by registered address. That is location only: we attribute no discharge to any of them, and we hold no state pollution control board records. Does showing the regional link help readers, or does it risk blaming plants without evidence? If there is an Indian public record we should be using, I would be grateful for a pointer.
>
> Demo: [link].
>
> [Name]

Use the corresponding author named on each paper:

- Lambert, Panwar, Taneja and Wellington (2026), [*Social Science & Medicine*](https://www.sciencedirect.com/science/article/pii/S0277953626003680), on the governance of pharmaceutical manufacturing
- Panwar et al. (2025), [*Frontiers in Microbiology*](https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2025.1658029/full), on antibiotic pollution in the Baddi area
- Siddique et al. (2026), [*Current Environmental Health Reports*](https://pubmed.ncbi.nlm.nih.gov/42867716), on hotspots and regulatory gaps in India
- Cameron et al. (2025), [*Global Health Action*](https://pmc.ncbi.nlm.nih.gov/articles/PMC12046612/), on stakeholder views of environmental AMR in India
- Lübbert et al. (2017), [*Infection*](https://pubmed.ncbi.nlm.nih.gov/28444620/), on antimicrobials around Hyderabad drug plants

*Change "student project" if it does not describe the sender.*

### 8. Practice Greenhealth

**Subject:** Would hospitals use this at contract renewal?

> Hello,
>
> RxFootprint helps a hospital see what is public about antibiotic manufacturing waste behind the drugs it buys. It covers 3,782 searchable US product codes, 3,018 of them antibiotics, and drafts questions to manufacturers where the record is empty. It does not score suppliers or show that any product is less polluting, and most of what it finds is missing evidence. Before we go further, we want to know whether sustainability staff could act on that. Could one member hospital's sustainability and pharmacy leads spend half an hour telling us what they would do with the output? "Nothing" is a useful answer.
>
> Demo: [link].
>
> [Name]

### 9. Vizient or Premier

**Subject:** Four wastewater questions for an antibiotic supplier RFI

> Hello,
>
> [Premier only: Your EPP Advisory Council guides the environmental questions in supplier RFIs.] [Vizient only: Your stewardship work brings supplier questions into sourcing decisions.] We drafted questions for antibiotic suppliers on site identity, certificate scope, wastewater measurement and permits, based on WHO's 2024 guidance and published Nordic tender criteria. They come from RxFootprint, a noncommercial tool built on public US records. In those records the ingredient maker is stated for only 33 of 3,018 indexed antibiotic NDCs, so the first question is simply who made it. The answers would show documentation, not lower emissions, and should not disrupt supply. Which of these do you already ask, and which could suppliers not answer?
>
> Questions: [one-page attachment].
>
> [Name]

### 10. Changing Markets Foundation

**Subject:** Tracing supply chains a decade after your India reports

> Hello,
>
> Your 2016 report on pharmaceutical pollution in India is in our project's reference list. RxFootprint now links US drug codes to factories using data ProPublica released, and shows which sites have public wastewater evidence. Coverage is thin: outside one certified Austrian site, no indexed product earned certificate credit from the certificates we checked. Missing evidence does not show pollution, and we ask anyone using the tool not to present it that way. Do you know of public site-level records from India or China that we should add? We would also like to hear where you think this framing is too cautious or not cautious enough.
>
> Demo: [link].
>
> [Name]

## What to attach

| Attachment | For |
|---|---|
| One generated supplier request with placeholders unfilled | Groups 3, 9 |
| [Methodology and citations](methodology-and-citations.md) | Groups 1, 4, 5, 6, 7 |
| Reviewer packet only: Sections 4 and 6 of the [validation protocol](practitioner-validation-protocol.md) | Groups 2, 3, 6 |
| Company table exported from [`companies.json`](../web/public/data/companies.json) | Group 5 |

Remove real supplier names from sample requests sent outside the validation test.

## Track results

| Date | Person and role | Route | Question asked | Reply | Change made | Permission to quote |
|---|---|---|---|---|---|---|
| | | | | | | |

**Success in the first round means:**

- three completed reviewer forms
- one written answer from ProPublica on `api_mfr` and licensing
- at least one correction published, with the date and source

Do not count page views, likes or meetings.

**Stop and fix before writing to anyone else if** a reader finds an unsupported compliance claim, a prompt to switch medicines, or a sentence that reads as an accusation against a named site.
