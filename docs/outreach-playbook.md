# Outreach playbook

**Goal:** get specific corrections from people who can act on this evidence. Publicity comes later, if at all.

**Status:** these are drafts for version 9.0.0. Nothing here has been sent, no organization named below has endorsed RxFootprint, and no external practitioner has completed the [validation protocol](practitioner-validation-protocol.md).

**First gate: licensing.** ProPublica releases its data under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): noncommercial use, with attribution and a link back to Rx Inspector. RxFootprint's product list and factory links come from it, so adding FDA label data does not remove the limit. WHO's 2024 guidance, the source of the WHO PNECs, is also noncommercial (CC BY-NC-SA 3.0 IGO). **Ask ProPublica first. Do not contact Vizient, Premier or any other purchasing group until ProPublica has answered in writing**, and do not offer a commercial pilot before the rights are settled.

**Check every message against [`LICENSE`](../LICENSE) and [`datapackage.json`](../web/public/data/datapackage.json).** Only the code is under the MIT License. Never write that RxFootprint, its data or its PNEC table is "open source" or "open data".

| Material | Terms | Before you attach or share it |
|---|---|---|
| Code | MIT | Free to share |
| Product and factory data | ProPublica, CC BY-NC 4.0 | Noncommercial only. Credit ProPublica |
| WHO PNEC values | CC BY-NC-SA 3.0 IGO | Noncommercial, same license. Never imply that WHO endorses this |
| AMRIA PNEC values | **All rights reserved** | Do not send the table. Link to AMRIA's PDF. Redistribution needs its permission |
| BSI certificates | Rights reserved by BSI | Link to BSI's page for each certificate. Never send a list that looks like its directory |
| AMR Benchmark | The Foundation's terms | Short summaries with a link to the report card |
| EEA E-PRTR v4 archive | CC BY 4.0 | Attribute the EEA, and say that it is historical (2007–2019) and tracks no antibiotic |
| Kneis et al. (2025) targets | CC BY 4.0 | Cite the paper. Never list them beside WHO or AMRIA values as if they were comparable |
| Company reports | Rights reserved by each company | Link to the report. Quote one sentence at most |
| Health Canada Drug Product Database | Open Government Licence – Canada | Attribute it |
| Health Canada Critical and Vulnerable Drug List | Canada.ca terms, noncommercial | Not covered by the Open Government Licence. Commercial use needs permission |
| GeoNames & OpenStreetMap / OpenFreeMap | CC BY 4.0 (GeoNames), ODbL 1.0 (OSM/OpenFreeMap) | Attribute both; keep precision labels and caveats beside any map point |

**The `--fda-only` build does not lift this gate yet.** It leaves out ProPublica, WHO, AMRIA and BSI data and holds 3,707 antibiotic NDCs, 2,989 of them linked to a site (133 only by unconfirmed label text). It includes CMS Medicaid volume, which is US government data. It has no certificates or PNECs, and the app says so wherever it would otherwise show them. But it is not legal clearance. Mention it to ProPublica as a possible answer, not to a purchasing group as a product. Details are in the [methodology](methodology-and-citations.md#licensing).

## What version 9 does

Use these descriptions. Do not go beyond them.

| Feature | Say | Do not say |
|---|---|---|
| Main finding | "No public record names the maker of the active ingredient for 96.9% of US-linked antibiotics (3,710 of 3,829). By FDA application instead of product code, across the whole index, it is 93.8% of 1,034" | "96.9% of all antibiotics," that the gap grew, or that the makers are hiding something |
| Products with no factory | "642 of 4,471 antibiotics have no factory on record. For 88 of them, another label under the same FDA application names a site, which we show as a lead" | "We found the factory for those 88." In our test, 9 of 589 single-site leads were wrong |
| Label-text matches | "For 188 products, the only tie to a factory is a maker and place printed on the label. We mark those as unconfirmed and attach none of the site's records" | "Linked to," without "unconfirmed," or any EPA, certificate or company fact about such a site beside the product |
| Medicaid volume | "In 2025, US Medicaid paid for 57.3 million outpatient prescriptions of 1,531 indexed antibiotics, $1.705 billion before rebates. 68.0% of those prescriptions had no certified site and no publicly reporting company behind a linked site. Counting the labeler's own reporting, 54.0%. 2.1% had a documented API site" | One share without the other, "hospital spending," "US antibiotic spending," or "$1.416 billion went to polluters" |
| Indian orders | "Matches five factories to a pollution board order for partial breach of permit conditions. The inspectors saw no effluent leaving the units, and nobody measured an antibiotic" | "Convicted," "polluting," that O.A. 24/2023 is decided or still open (it was listed for final hearing on 19 August 2026, and we found nothing later through 24 December 2026), or any unit's payment status without the source's own contradiction on Aurobindo Unit VII |
| More-documented options | "876 products have an AB- or AP-rated equivalent, under another FDA application, with more public paperwork. For 605 of them, every option links to one factory" | "Safer," "cleaner" or "switch to" |
| Hospital injectables | "Compares 714 AP-rated injectables. 705 have an equivalent under another application, and 66 have one with more public paperwork" | "Interchangeable," or that an AP code settles vial size, diluent or IV compatibility |
| Shared applications | "Marks labels that share one FDA application. Four labelers sell piperacillin/tazobactam under ANDA-065523, and all link to one plant" | "Only one plant makes it," or that a shared application proves a shared site. Cefepime under ANDA-065441 also has four labelers, but three linked sites |
| Company reporting | "Credits a company only if it publishes compliance results itself. Six of the 44 we review do, all of them among the 14 we checked against the AMR Benchmark. 0 of the 30 whose own reports we read publish results against antibiotic limits" | "44 companies in the Benchmark," that the 30 publish nothing at all (23 have general environmental reports), that a zero liquid discharge claim meets a limit, or that a company we do not credit reports nothing. Fresenius Kabi and Viatris publish a method, and Sun Pharma reported to the Benchmark in confidence |
| Accuracy | "We audited 100 antibiotics from version 6 against raw FDA inputs, reran the automatic checks for version 8, and publish [the results and our past errors](accuracy-audit.md)" | "Validated," one overall accuracy figure, or that anyone read labels again for version 7 or 8 |
| DailyMed label declarations | "Shows the establishments and operations declared on the FDA label, where the label lists them and we have read it. So far that is 4,456 of 4,471 antibiotics, or 99.7%" | "Shows which factory made your bottle," or that FDA approved the site |
| BSI certificates | "Holds 57 reviewed certificates at 16 US-linked sites, each linked to BSI's own page. 79 products earn credit: 36 at Qilu Antibiotics, 18 at Sandoz, 14 at ACS Dobfar, 9 at Pfizer Ireland and 2 at Wyeth Lederle in Catania" | "79 certified drugs," that we hold or publish BSI's directory, that a company outside our reviewed set is not certified, "certified to WHO standards," or that Mylan's certificates cover a listed product |
| Certificate expiry warnings | "Flags a certificate with 30 days or fewer left, or past its date, and asks the supplier about renewal. KM 788566 is flagged now: it expires on 9 January 2027" | "Tracks renewals," or that a lapsed date means the site failed |
| EPA discharge breakdown | "Separates numeric exceedances, overdue reports and action levels. The permits reviewed do not cover antibiotics, and only 9 of 36 flagged sites had reports to review. Notes say where a count needs care: Cerovene's 3 formal actions are one case" | "Shows antibiotic pollution," "clean record," or a count without its note |
| EU register archive | "Shows what 14 European sites reported to the EU pollutant register up to 2019" | "Current," or anything about antibiotics. The register tracks none |
| Letters | "Drafts one request to each labeler with an evidence gap, including labelers of products with no linked factory, and one that asks a repackager to forward it" | "Tells you who holds your contract" |
| Supplier Follow-Up Register | "Records what a supplier answered, refused or claimed as confidential, and what is missing. It is saved in your browser and exports to CSV or JSON" | "Verifies documents," "private on a shared computer," "scores suppliers," or "calibrated on Norwegian data" |
| Canada | "Covers 569 marketed DINs. No public record links any of them to a factory. 126 have only one DIN owner for that ingredient, strength, form and route. For 247, we show what the owner's group reports as a company" | "Sole source," that company reporting describes a DIN's factory, or that a DIN owner is the manufacturer |
| Factory map (`/map`) | "Maps 769 of 995 US-linked factories on an interactive globe and street map: 135 from government facility registries, 171 at street level and 463 at postal or city level, leaving 226 unlocated. Precision rings show uncertainty; desk-checked by AI, not field-verified" | "Pinpoints every factory," "shows discharge points," "rooftop accuracy," or that an unlocated factory does not exist |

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

**Group 9 waits for the licensing answer** described at the top of this page. Hospital or nonprofit status does not settle it by itself.

## Templates

Each is a short paragraph plus a greeting and sign-off.

### 1. ProPublica

**Subject:** Using rx-inspector-data to trace wastewater evidence: two questions

> Hello Rx Inspector team,
>
> Your README asks researchers how the database helps their work, so here is one use. RxFootprint joins your 47,705 NDC-to-factory rows to public wastewater certificates, company reporting and EPA records, and shows what stays unknown. Your `api_mfr` field identifies an ingredient maker on 1,065 links, covering 891 NDCs. We also read the operations declared on DailyMed labels, for 4,456 antibiotics, and label each source so the two are never confused. We do not measure pollution, and we do not infer a site's role from its FDA registration. Are we right to treat a blank `api_mfr` as "not stated" rather than "not an API maker"? In our audit, the two sources shared a site for 2,095 of 2,113 antibiotics, though many of your links also came from labels. Separately, would free use by hospitals, and by commercial purchasing groups, fall within your noncommercial license?
>
> Demo: [link]. Method: [link].
>
> [Name]

### 2. Stewardship pharmacists (ASHP or SIDP)

**Subject:** Can you break a formulary evidence tool?

> Hello [name],
>
> ASHP's 2026 policy position 2612 supports environmentally sustainable drug manufacturing, but a formulary list rarely shows who made a drug or what is public about its wastewater. RxFootprint checks a list of NDCs against public records inside the browser, so the list is not uploaded. In our 25-line sample formulary, 16 lines are injectables and 8 had a more-documented AB- or AP-rated option, which is never a reason to switch. For repackaged drugs it follows the label back to the source product, two steps at most, and flags anything that does not match. It gives no clinical advice, and finding no option does not prove a drug is sole source. I am looking for one stewardship or P&T pharmacist to work through four scenarios based on real records without seeing our expected answers. Would you try it, or tell me which line would worry you most in a shortage?
>
> Demo: [link]. Protocol: [reviewer packet only].
>
> [Name]

*Say "SIDP" and drop the first clause when writing to SIDP.*

### 3. Amgros

**Subject:** Would these supplier questions work beside Nordic criteria A to D?

> Hello,
>
> Could you pass this to whoever works on environmental criteria for antibiotic tenders? RxFootprint is a free tool that turns gaps in public US records into supplier questions, using your published Nordic criteria A to D and WHO's 2024 guidance. For example, it asks which sites a certificate covers, whether results come from chemical analysis or mass balance, and whether they were measured before or after dilution. A follow-up register then records which answers came with evidence, and we used the reasons Sykehusinnkjøp published in September 2024 for marking answers down to decide what to ask. The tool relies on US product codes, so it cannot assess Nordic products, and we have not tested the register against real tender replies. Which of the attached questions would a supplier find ambiguous or easy to avoid? A one-line answer would help.
>
> Sample request: [attachment]. Method: [link].
>
> [Name]

### 4. Joakim Larsson group and CARe

**Subject:** Are we misusing PNECs? A short check

> Dear Professor Larsson,
>
> RxFootprint shows WHO 2024 and AMR Industry Alliance PNECs side by side for the antibiotics in US drug records. In our merge of the two tables, 18 of 134 entries differ on at least one shared endpoint. Most gaps are small, but ciprofloxacin is 23 ng/L for resistance in WHO's table and 60 ng/L in the Alliance's. We use these only as reference targets, because we hold no antibiotic discharge measurements for any factory. We cite your 2007 Patancheru study as regional evidence and attribute nothing to a named plant. Is there anything in our PNEC section you would consider misleading, especially how we explain the ciprofloxacin gap?
>
> Section: [link to methodology, section 3].
>
> [Name]

### 5. Access to Medicine Foundation

**Subject:** Please check how we restate your 2026 AMR Benchmark

> Hello Benchmark team,
>
> RxFootprint, a free public tool, cites your 2026 AMR Benchmark on antibiotic manufacturing waste. We state that 17 companies were assessed, ten report on their own sites, eight report on suppliers, and none reports meeting WHO's Stringent level before release. We also label the 14 companies we checked against your report cards by whether their reporting is public, partly public, given only to the Benchmark, historical or not found, and credit only the six that we found publishing compliance results themselves. Those labels are our reading of your report cards, not your ratings, and we say that company results are not site or product results. Thirty more companies in our list are judged on their own reports and are marked as outside our Benchmark review. For Lupin and Dr. Reddy's we rest on your 2018 edition. Would someone check the attached 14-row table for errors? We will correct any row you flag.
>
> Table: [attachment from companies.json].
>
> [Name]

### 6. AMR Industry Alliance and BSI

**Subject:** Certificate scope and PNEC table date: two factual checks

> Hello,
>
> RxFootprint matches BSI Minimized Risk of AMR certificates to FDA site records, and credits a product only when the ingredient, stage, dosage form and address are compatible and the certificate is in date. We removed credit from 32 amoxicillin and penicillin V links, because KM 787696 covers the ingredient and no public record shows who made it for those products. We removed our copy of your public directory, and now hold facts on 57 reviewed certificates at 16 sites, each linked to its page. Two of them, KM 788566 and KM 814095, expire on 9 January 2027. We know our list is incomplete, and we state that certification to your standard is not WHO Good or Stringent. Is there a public list showing the molecule, salt, stage, dosage form and address for every certificate? Also, your PNEC Table 1 file is named February 2026 but its pages say "Revision Date: 16-June-2026," so which date should we cite? We would welcome an introduction to the BSI scheme lead.
>
> One more, for the Alliance: our data file includes values from your PNEC table, marked as all rights reserved. May we keep them there for noncommercial use, or should we only link to your PDF?
>
> Our certificate records: [link].
>
> [Name]

### 7. Researchers in the poster's reference list

**Subject:** Your paper on [topic], and a tool that may have the same blind spot

> Dear Dr [name],
>
> Your paper, [title], shaped a student project on who is accountable for pharmaceutical pollution. We have since built RxFootprint, which links US drug codes to factories and shows which wastewater evidence is public. It places 19 factories in the Patancheru–Bollaram and Baddi study regions by registered address. That is location only, and we attribute no discharge to any of them. Separately, we match five Polepally factories to a Telangana pollution board order for permit breaches, and say that it is not an antibiotic measurement. Three of the five send wastewater to the PETL plant and are linked to antibiotics in our index, and we now flag that routing on 172 products. Does showing the regional link help readers, or does it risk blaming plants without evidence? If there is another Indian public record we should be using, I would be grateful for a pointer.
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
> RxFootprint helps a hospital see what is public about antibiotic manufacturing waste behind the drugs it buys. It covers 5,235 searchable US product codes, 4,471 of them antibiotics, and drafts questions to suppliers wherever the evidence has a gap. A follow-up register keeps track of what they answer and what is still missing. It does not score suppliers or show that any product is less polluting, and most of what it finds is missing evidence. Before we go further, we want to know whether sustainability staff could act on that. Could one member hospital's sustainability and pharmacy leads spend half an hour telling us what they would do with the output? "Nothing" is a useful answer.
>
> Demo: [link].
>
> [Name]

### 9. Vizient or Premier

**Subject:** Four wastewater questions for an antibiotic supplier RFI

> Hello,
>
> [Premier only: Your EPP Advisory Council guides the environmental questions in supplier RFIs.] [Vizient only: Your stewardship work brings supplier questions into sourcing decisions.] We drafted questions for antibiotic suppliers on site identity, certificate scope, wastewater measurement and permits, based on WHO's 2024 guidance and published Nordic tender criteria. They come from RxFootprint, a noncommercial tool built on public US records. No public record names the maker of the active ingredient for 96.9% of the US-linked antibiotics we index, so the first question is simply that. In 2025, 68.0% of US Medicaid outpatient antibiotic prescriptions in our index were for products with no certified site and no publicly reporting company behind a linked site, or 54.0% if the labeler's own reporting counts. That is not hospital volume, so your own data would show the gap better. Where the supplier is a repackager, the letter asks it to forward the request to the maker. The answers would show documentation, not lower emissions, and should not disrupt supply. Which of these do you already ask, and which could suppliers not answer?
>
> Questions: [one-page attachment].
>
> [Name]

### 10. Changing Markets Foundation

**Subject:** Tracing supply chains a decade after your India reports

> Hello,
>
> Your 2016 report on pharmaceutical pollution in India is in our project's reference list. RxFootprint now links US drug codes to factories, using ProPublica's data and FDA labels, and shows which sites have public wastewater evidence. Coverage is thin: most products have no public certificate that covers them, and the US discharge permits we reviewed do not test for antibiotics. Missing evidence does not show pollution, and we ask anyone using the tool not to present it that way. We match five Indian factories to a pollution board order, and those records concern permits, not antibiotic levels. Do you know of other public site-level records from India or China that we should add? We would also like to hear where you think this framing is too cautious or not cautious enough.
>
> Demo: [link].
>
> [Name]

## What to attach

| Attachment | For |
|---|---|
| One generated supplier request with placeholders unfilled | Groups 3, 9 |
| Blank Supplier Follow-Up Register (CSV) | Groups 3, 8, 9 |
| [Methodology and citations](methodology-and-citations.md) | Groups 1, 4, 5, 6, 7 |
| Reviewer packet only: Sections 4 and 6 of the [validation protocol](practitioner-validation-protocol.md) | Groups 2, 3, 6 |
| [Accuracy audit](accuracy-audit.md) and [geocoding audit](geocoding-audit.md) | Groups 1, 2, 5, 6 |
| [`LICENSE`](../LICENSE), for the third-party data notice | Groups 1, 6, 9 |
| The 14 rows of [`companies.json`](../web/public/data/companies.json) with `amr_benchmark_2026_assessed: true` | Group 5 |

Remove real supplier names from sample requests sent outside the validation test. A supplier request quotes PNEC values from AMRIA's table, so send only the few it needs, with the link.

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
