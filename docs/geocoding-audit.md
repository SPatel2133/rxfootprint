# Factory coordinate audit · RxFootprint 9.0.0

**26 December 2026 · AI-assisted desk review and automated cross-check.** Of 995 FDA-linked registrations, 769 have a map point. Only 135 have a facility point reported by a registry. The other 634 describe a street, industrial area, village, postal area or city. A pin cannot identify a discharge point or establish exposure. No human field verification took place.

## What the map can show

| Published precision | Factories | Meaning |
|---|---:|---|
| facility_reported | 135 | 121 EPA ECHO FRS and 14 historical EEA E-PRTR points. A point can represent a large complex. |
| street | 171 | 158 Census street interpolations and 13 reviewed street, address or campus points. No rooftop claim. |
| postal_or_city | 463 | 294 GeoNames postal means, 77 GeoNames cities and 92 reviewed localities. Multiple FEIs may share a point. |
| unlocated | 226 | Coordinates and source are null. |

**Zoom guidance.** Keep cities, villages and all reviewed area proxies at city scale (zoom ≤9). Postal means also warrant city scale by default, especially Indian PINs. Even with an area overlay, cap postal detail at zoom 11. The widest observed postal discrepancy was 10.843 km. A map should show the precision label even when a small sample gives a small median. Avoid interpreting the p90 as a containment guarantee.

## Evidence and safeguards

1. Matched the selected FDA DECRS registration by FEI and SHA-256 of the compact UTF-8 JSON array of name, verbatim registered address and two-letter country, without normalizing the strings. A missing snapshot entry, expired registration or changed fingerprint suppresses the point. The build records missing and stale counts separately. Regenerating the full dataset uses the pinned points offline.
2. [EPA ECHO](https://echodata.epa.gov/echo/echo_rest_services.get_facilities?p_ncs=325411,325412&output=JSON) supplied FacLat/FacLong (columns 19/20) for 116 of 121 reviewed or exact registry IDs. Individual FRS queries supplied 110071941360, 110070912078, 110004124402, 110070736601 and 110030729380. All 121 passed the declared state or territory polygon. For FEI 1810189 at 7000 Portage Road, FRS says Portage 49002 and FDA says Kalamazoo 49001. The existing permit review supports the link. The difference remains in the snapshot.
3. For the [EEA register](https://industry.eea.europa.eu/industrial-emissions/), all 14 FEIs, names, addresses and facility identifiers agreed with the verified E-PRTR extract and current factory data. All passed their country polygons. The archived March 2021 v4 extract covers **2007–2019**. It cannot establish current operation or emissions. Eight pending candidates were excluded. A reviewed locality for one of those FEIs confers no E-PRTR linkage.
4. The [Census Batch Geocoder](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) received the remaining 200 US addresses using Public_AR_Current. Removed suite text, preserved directional components, selected an explicitly listed number for compound streets, and retained road and kilometre markers in Puerto Rico. Of 153 exact matches, 22 non-exact matches and 25 misses, only the exact results and [five locked non-exact results](../pipeline/census_review.json) were accepted. Those five cover two alternative listed numbers, a unit suffix, an ordinal and a city typo. Conflicting street types, directional differences, ZIP changes and uncertain corrections were withheld. Of ten Puerto Rico registrations coded US, three have EPA points and seven have unresolved Census kilometre addresses.
5. Reviewed all 26 hotspot registrations, 16 BSI registrations and five NGT order sites against their own addresses. [The snapshot](../pipeline/factory_coords.json) retains the feature URL or registry ID, query, retrieval date, locality level and individual caveats. For [OpenStreetMap](https://www.openstreetmap.org/copyright) features we used a named node or the centre of a feature's bounding box, with individual checks and throttled regional extracts. No public Nominatim batch was used. The five NGT sites share the Polepalli village point near Jadcherla. Their plot boundaries remain unknown. BSI's Kundl site uses E-PRTR. The Graz/Werndorf FEI 3003708554 names two places and BSI covers only Graz. It stays unlocated. The raw Irish addresses supplied Inverin, Little Island, Limerick and Dún Laoghaire where structured cities were missing.
6. [GeoNames](https://www.geonames.org/) cities1000 and postal files were matched locally. Namesakes require a unique region match, including Taizhou in Jiangsu versus Zhejiang. Explicit village and district qualifiers block Indian district-centre fallbacks. Each postal member must be within 25 km of the arithmetic mean. A city and postal mean more than 25 km apart disqualify the result, except that an Indian mean strictly inside its registered PIN polygon stands (see below). In China several postal entries reproduce the city centre, so those receive only city precision. Identified outlying towns were withheld.
7. A small cluster can still be wrong. GeoNames 502307 places Isnapur near 17.96° N. The village record and independent OSM node agree near 17.54° N. For all automatic Indian candidates we also required containment in the [India Post PIN boundary](https://www.data.gov.in/catalog/all-india-pincode-boundary-geo-json) or a boundary vertex within 5 km. We used the [cleaned GIS download](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean). The same screen applies to reviewed Indian points on every rebuild. It leaves 48 candidates withheld. The national PIN screen and the post-office comparison below use different features from related sources.
8. Refresh checks each rounded point with [Natural Earth 1:10m](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_admin_0_countries.geojson) or [US Census 2022 state polygons](https://github.com/uscensusbureau/citysdk/blob/master/v2/GeoJSON/500k/2022/state.json), including a separate Puerto Rico polygon. Two Ringaskiddy points (3002807852 and 3007029098) fell outside the generalized Irish coastline but passed [Ordnance Survey Ireland 2024 via geoBoundaries](https://www.geoboundaries.org/api/current/gbOpen/IRL/ADM0/) (CC BY 4.0). Eight other polygon failures were withheld. The saved land interval is the containing west/east crossing pair at the published latitude, accounting for holes. Offline checks verify that slice and jurisdiction. A new latitude requires revalidation.

### Why 226 points are missing

The 46 inactive registrations have no address. Among 180 active records, 25 have no Census match, 17 have a rejected Census match, 19 have a postal/city conflict, 15 have dispersed postal clusters without a usable city, 5 Indian postal entries name another state, 29 lack a reliable unique locality, 48 fail Indian PIN corroboration, 13 name outlying Chinese localities, 8 fail the coastline or country check and one has the two Austrian addresses. No country centroid is substituted.

## Indian industrial districts

An earlier build mapped none of the 24 registrations that mention Ahmedabad. The reasons recorded were 11 without a corroborating PIN boundary, 7 with a postal/city conflict and 6 with a dispersed postal cluster.

**The district town was not the main cause.** FDA registrations often give the district (Ahmedabad) as the city, while these villages and towns lie 18–44 km from its centre. But the GeoNames postal entries were also wrong. All five for PIN 382213 share one point, 22.7611, 72.2477, which is 18 km outside that PIN's polygon. Most entries for 382210, 382110 and 382225 repeat it. In Bengaluru, the 560076, 560099, 560100 and 560105 means fall 35–43 km from their polygons, and Bachupally's 500090 averages 19 km south of its polygon. Removing the distance rule alone would have fixed no Ahmedabad site.

**District rule.** When a compact Indian postal cluster has its mean strictly inside the registered PIN polygon, a district town more than 25 km away no longer rejects it. The 5 km edge allowance does not count here. Dholka shows why: its misplaced mean is under 4 km from the polygon edge and about 19 km from the town. The rule adds four registrations, all at Pithampur in Dhar district. The 25 km cluster limit, the state check and the country check are unchanged.

**Territory names.** Four Daman registrations were withheld because FDA and GeoNames name the merged Union Territory differently. Treating those names as one place added them at the 396210 postal mean.

**Reviewed localities.** 28 named villages, estates and towns now cover 55 registrations. Each requires its own name, PIN and state in the FDA address, and an address that matches two gets neither. They are used only after the GeoNames result fails. Every point is area only and passes the same PIN and land checks. 9 of the 55 lie just outside their PIN polygon, by 0.5 to 3.5 km to the nearest saved vertex: four at Bachupally, two at Bommasandra and one each at Moraiya, Changodar and Gagillapur. For Moraiya and Changodar the registration uses the older Sarkhej PIN 382210, while India Post now lists both under 382213.

Twenty of the 24 Ahmedabad registrations now have a point. Four stay unlocated:

- 3003157498 names plots in two villages, Matoda and Chacharwadi, under PIN 382210. Matoda is 5.8 km outside it.
- 3013353854 names Gallops Industrial Park-II under Sanand's PIN. No independent source placed the park.
- 3008449456 is in Navrangpura, 380014. The boundary file has no polygon for that PIN.
- 3005029956 is at Indrad. A mapped Torrent plant is 7.0 km outside the registered PIN 382721.

The last column gives the distance to a second named feature where one was found. Over these 15 pairs the median is 1.29 km and the maximum 2.14 km. These are consistency checks chosen by hand, not part of the sixty-site sample. Some compare a village with a nearby estate or plant, and India Post offices share an origin with the PIN polygons. An India Post record without a site code is cited by its feature number (FID) in the cleaned office file.

| Locality | PIN | FEIs | Published point | Second feature | km |
|---|---|---:|---|---|---:|
| Matoda | 382213 | 9 | [Matoda station, Sanand taluka, for the village and the PHARMEZ zone. 1.3 km from India Post's Matoda B.O.](https://www.openstreetmap.org/node/6759428796) | India Post Matoda B.O. | 1.29 |
| Changodar | 382213, 382210 | 2 | [Changodar post office, Sanand taluka. India Post now lists it under 382213.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#WEG02765) | OSM n4488285392, a temple named Changodar | 1.53 |
| Moraiya | 382213, 382210 | 1 | [Moraiya village post office, Sanand taluka. India Post now lists it under 382213.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-23801) | GeoNames 1262798, Moraiya station | 2.14 |
| Vasna Chacharvadi | 382213 | 1 | [Vasna Chacharvadi village post office, Sanand taluka.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-23809) | none found | |
| Charal | 382110 | 1 | [Charal village post office (Charel B.O.), Sanand taluka. GIDC Sanand-II plot unresolved.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-24280) | OSM w609272229, Charal substation | 1.57 |
| Pipan | 382110 | 1 | [Pipan village post office (Pimpan B.O.), Sanand taluka.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-23798) | none found | |
| Rajoda | 382220 | 1 | [Rajoda village post office, Bavla taluka.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-23596) | OSM w1416336949, Rajoda substation | 0.85 |
| Lodariyal | 382220 | 1 | [Lodariyal substation, named for the village. Village scale only.](https://www.openstreetmap.org/way/138436208) | none found | |
| Dholka | 382225 | 1 | [Dholka town for Trasad Road. Plot unresolved.](https://www.geonames.org/1272733/) | India Post WEG14084, Dholka H.O. | 0.31 |
| Valthera | 382225 | 1 | [Valthera substation, named for the village in Dholka taluka. Village scale only.](https://www.openstreetmap.org/way/1416336951) | none found | |
| Bileshwarpura | 382729 | 1 | [Bileshvarpura health subcentre, Kalol taluka. Village scale only.](https://www.openstreetmap.org/node/8035718375) | OSM n2501595257, Torrent Pharmaceuticals | 1.82 |
| Bachupally | 500090 | 4 | [Bachupally locality, 2.1 km outside the 500090 polygon. India Post lists Bachupally B.O. under this PIN.](https://www.openstreetmap.org/node/2002214372) | India Post Bachupally B.O. | 1.34 |
| Gandimaisamma | 500043 | 1 | [Gandimaisamma locality at the crossroads named by FDA.](https://www.openstreetmap.org/node/571350232) | none found | |
| Gagillapur | 500043 | 1 | [Gagillapur village post office, 0.5 km outside the PIN polygon.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-21215) | none found | |
| Panelav | 389350 | 2 | [Mapped Panelav pharmaceutical plant, Halol taluka. Operator not verified, so village scale only.](https://www.openstreetmap.org/way/548676257) | none found | |
| Ujeti | 389350 | 1 | [Ujeti village post office, Halol taluka.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#FID-26946) | none found | |
| Kunja | 173025 | 1 | [Dental college on Rampur Ghat Road, which FDA places opposite the site. Locality scale only.](https://www.openstreetmap.org/node/6993508901) | none found | |
| Mandideep | 462046 | 1 | [Mandideep town. Industrial Area No. 2 plot unresolved.](https://www.openstreetmap.org/node/1109069206) | India Post WEG17795, Mandideep S.O. | 0.25 |
| Veerasandra | 560100 | 1 | [Veerasandra Industrial Estate bounds centre. Plot unresolved.](https://www.openstreetmap.org/way/38754602) | India Post WEG15867, Electronics City S.O. | 2.02 |
| Electronics City | 560100 | 1 | [Electronic City locality. The 20th kilometre on Hosur Road is unresolved.](https://www.openstreetmap.org/node/12123440858) | India Post WEG15867, Electronics City S.O. | 0.74 |
| Bilekahalli | 560076 | 2 | [Bilekahalli locality by Bannerghatta Road.](https://www.openstreetmap.org/node/9851225174) | none found | |
| Bommasandra | 560099, 560105 | 7 | [Bommasandra Industrial Area by Jigani Link Road. Industrial locality only.](https://www.geonames.org/6695468/) | India Post WEG15861, Bommasandra I.E. S.O. | 1.03 |
| Madkaim | 403404 | 1 | [Madkai Industrial Estate, Ponda taluka.](https://www.openstreetmap.org/node/11007901225) | India Post Marcaim B.O. | 0.72 |
| Waluj | 431136 | 1 | [Waluj MIDC industrial area. Individual plots unresolved.](https://www.openstreetmap.org/node/4496621189) | India Post WEG18266, Bajaj Nagar MIDC Waluj S.O. | 2.07 |
| Jawaharlal Nehru Pharma City | 531019 | 5 | [Jawaharlal Nehru Pharmacity post office, inside the estate.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#WEG01402) | India Post Thadi B.O. | 1.15 |
| Jeedimetla | 500055 | 2 | [IDA Jeedimetla post office in the APIIC estate.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#WEG12036) | none found | |
| Additional Ambernath | 421506 | 2 | [Additional Ambernath post office in the MIDC estate.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#WEG06272) | none found | |
| Jarod | 391510 | 2 | [Jarod village post office, Waghodia taluka.](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#WEG14805) | none found | |

## Sixty-site sample

The sample includes 27 Indian registrations. Ranking uses ascending SHA-256 of the ASCII string `rx9-42/` followed by the FEI. The design is stratified and constrained by reference availability. We used the first ten EPA sites with an exact independent Census return, the first six E-PRTR sites, and ten distinct US Census addresses with matching OSM house numbers and streets among the first 36 exact candidates. For GeoNames postal we took the first 16 distinct Indian PINs with one identified India Post office in or near the PIN polygon. Adding the four Daman registrations brought PIN 396210 into that ranking, so FEI 3006370524 replaced 3005151016 (Alathur, 2.047 km). The remaining review strata used available matched controls for ten Indian localities, two reviewed streets and six cities. The [frozen control ledger](../pipeline/geocode_audit.json) fixes the address hashes, tested points and independent references so the exact sample can be replayed without a network. The reviewed localities added later were not in the pool those strata came from. The selection favours verifiable addresses. It does not estimate a population error rate.

Distances are great-circle kilometres (radius 6,371 km) calculated before rounding. Median averages the two central values for even samples. P90 is the nearest rank, ordered value number ceil(0.9 × n). A changed fingerprint, source or point removes that observation from the published audit. The four groups in `method_error_km` pool the registry sources, pool reviewed streets with Census, and count reviewed villages and towns in the city-scale group. The six source estimates appear separately in `source_error_km`.

| Method group | n | Median km | P90 km |
|---|---:|---:|---:|
| city | 16 | 2.211 | 6.214 |
| facility_reported | 16 | 0.128 | 0.438 |
| postal | 16 | 2.778 | 7.480 |
| street | 12 | 0.155 | 0.410 |

| Published source | n | Median km | P90 km |
|---|---:|---:|---:|
| eea_eprtr | 6 | 0.172 | 0.438 |
| epa_echo | 10 | 0.128 | 0.408 |
| geonames_city | 6 | 2.572 | 10.559 |
| geonames_postal | 16 | 2.778 | 7.480 |
| reviewed_site | 12 | 1.915 | 3.179 |
| us_census | 10 | 0.155 | 0.386 |

**Interpretation.** The audit measures discrepancies between two points. Census interpolations, post offices, gates, postal areas and road segments are proxies for the FDA address. Some sources can share upstream data. The largest postal discrepancy is Nelamangala (3009150119), where the registration names the 34th kilometre on NH4. The 10.559 km city outlier is Frankfurt versus the Höchst east gate. For the Mississauga street point the 1.840 km reference difference is to the broader L5N postal area. No retained sample exceeds 25 km. These controls cannot establish rooftop accuracy. The city sample has no Chinese street control, so do not generalize its p90 to the industrial outskirts of large Chinese municipalities.

### Individual comparisons

OSM identifiers use n for node and w for way. The India Post WEG codes identify the comparison post office. The reference column gives latitude then longitude.

| FEI | Source | Verbatim FDA address | Independent check | Reference | km |
|---|---|---|---|---|---:|
| 3002806523 | eea_eprtr | Biochemiestrasse 10, Kundl, Tyrol A-6250, Austria (AUT) | [OSM w95427056 · Biochemiestraße 10](https://www.openstreetmap.org/way/95427056) | 47.4690784, 11.9819406 | 0.268 |
| 3002807242 | eea_eprtr | Via Fossignano 2, Aprilia, Latina 04011, Italy (ITA) | [OSM w76749658 · Via Fossignano segment](https://www.openstreetmap.org/way/76749658) | 41.598812, 12.6157648 | 0.077 |
| 1000282452 | eea_eprtr | 305/29 Ostravska, Opava,  747 70, Czech Republic (CZE) | [OSM n2770599575 · Ostravská 305/29](https://www.openstreetmap.org/node/2770599575) | 49.9192961, 17.9675171 | 0.333 |
| 3002806294 | eea_eprtr | Kabay Janos u. 29., Tiszavasvari, - H4440, Hungary (HUN) | [OSM n9903560580 · Kabay János utca 29](https://www.openstreetmap.org/node/9903560580) | 47.945592, 21.374097 | 0.067 |
| 3003229486 | eea_eprtr | Friedrich-Ebert-Str. 217-333, Wuppertal,  42117, Germany (DEU) | [OSM w256153905 · Friedrich-Ebert-Straße 217](https://www.openstreetmap.org/way/256153905) | 51.2492562, 7.116795 | 0.002 |
| 3002806293 | eea_eprtr | VIA TONALE 87, Albano Sant'Alessandro (BG),  24061, Italy (ITA) | [OSM n14367157046 · ACS Dobfar](https://www.openstreetmap.org/node/14367157046) | 45.6825193, 9.777379 | 0.438 |
| 3009686761 | epa_echo | 1033 Stoneleigh Ave, Carmel, New York (NY) 10512-2414, United States (USA) | [Census TIGER 631842968 · 1033 STONELEIGH AVE, CARMEL, NY, 10512](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 41.411420008925, -73.666614178335 | 0.095 |
| 3003194604 | epa_echo | 4955 Orange Drive, Davie, Florida (FL) 33314, United States (USA) | [Census TIGER 114714251 · 4955 ORANGE DR, DAVIE, FL, 33314](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 26.066351367682, -80.212229090675 | 0.172 |
| 1628196 | epa_echo | 10863 Rockley Rd, Houston, Texas (TX) 77099-3405, United States (USA) | [Census TIGER 641840458 · 10863 ROCKLEY RD, HOUSTON, TX, 77099](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 29.665074230439, -95.570694087889 | 0.023 |
| 1000119390 | epa_echo | 1205 11th Street, Charles City, Iowa (IA) 50616, United States (USA) | [Census TIGER 7343244 · 1205 11TH ST, CHARLES CITY, IA, 50616](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 43.052731296504, -92.701921816453 | 0.755 |
| 3008298016 | epa_echo | 330 Oser Avenue, Hauppauge, New York (NY) 11788-3630, United States (USA) | [Census TIGER 113982299 · 330 OSER AVE, HAUPPAUGE, NY, 11788](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 40.816638564643, -73.260652707568 | 0.161 |
| 3008585015 | epa_echo | 429 S West Street, Syracuse, New York (NY) 13202, United States (USA) | [Census TIGER 46622789 · 429 S WEST ST, SYRACUSE, NY, 13202](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 43.04670190495, -76.158424918632 | 0.009 |
| 3002936358 | epa_echo | 11570 6th Street, Rancho Cucamonga, California (CA) 91730, United States (USA) | [Census TIGER 144969654 · 11570 6TH ST, RANCHO CUCAMONGA, CA, 91730](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 34.08465527119, -117.551862413749 | 0.034 |
| 3009518416 | epa_echo | 400 S Technology Dr, Central Islip, New York (NY) 11722, United States (USA) | [Census TIGER 114236658 · 400 S TECHNOLOGY DR, CENTRAL ISLIP, NY, 11722](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 40.767403013828, -73.201977479726 | 0.408 |
| 1510690 | epa_echo | 1809 Wilson Road, Columbus, Ohio (OH) 43228, United States (USA) | [Census TIGER 218689106 · 1809 WILSON RD, COLUMBUS, OH, 43228](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 39.990986879768, -83.109711052033 | 0.071 |
| 3011632 | epa_echo | 2929 Northup Way, Bellevue, Washington (WA) 98004, United States (USA) | [Census TIGER 186605414 · 2929 NORTHUP WAY, BELLEVUE, WA, 98004](https://geocoding.geo.census.gov/geocoder/locations/addressbatch) | 47.635378487755, -122.189798921088 | 0.178 |
| 3002809586 | geonames_city | Halol-Baroda Highway, Halol, Gujarat 389350, India (IND) | [India Post WEG14686 · Halol](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 22.50694, 73.47333 | 0.425 |
| 3002806632 | geonames_city | Einsteinweg101, Leiden,  2333 CB, Netherlands (NLD) | [Dutch BAG 0546200000005468 · Einsteinweg 101](https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=2333CB%20101&fq=type:adres&rows=1) | 52.16732971, 4.45484952 | 2.792 |
| 3002806462 | geonames_city | Kaiser-Wilhelm-Allee 101 - 103, Leverkusen, Nordrhein-Westfalen 51368, Germany (DEU) | [CHEMPARK · Kaiser-Wilhelm-Allee 101–103](https://geopark.chempark.de/GP_WEB/docs/anfahrt_lev.pdf#page=2) | 51.01286, 6.99159 | 2.005 |
| 1000346340 | geonames_city | Unit 9 Ash Road Wrexham Industrial Estate, Wrexham,  LL 13 9UF, United Kingdom (GBR) | [ONS postcode LL13 9UF](https://api.postcodes.io/postcodes/LL139UF) | 53.048491, -2.927426 | 4.276 |
| 3002807910 | geonames_city | Swensweg 5, Haarlem,  2031 GA, Netherlands (NLD) | [Dutch BAG 0392200000062763 · Swensweg 5](https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=2031GA%205&fq=type:adres&rows=1) | 52.38653853, 4.67021217 | 2.353 |
| 3003195501 | geonames_city | Brüningstr. 50, Frankfurt am Main,  65926, Germany (DEU) | [Industriepark Höchst east gate · Brüningstraße 50](https://www.industriepark-hoechst.com/de/stp/zugang/anfahrt-toroeffnungszeiten/) | 50.09722222, 8.53888889 | 10.559 |
| 3008861587 | geonames_postal | Plot No.: 810, Sector - III, Industrial Area, District : Dhar, Pithampur, Madhya Pradesh 454775, India (IND) | [India Post WEG18086 · Pithampur](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 22.61731, 75.68653 | 1.986 |
| 3013791804 | geonames_postal | Survey No. 21 to 27, Derasam Village, Srikakulam, Andhra Pradesh 532409, India (IND) | [India Post WEG01528 · Pydibheemavaram](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 18.14111, 83.62153 | 3.640 |
| 3004082076 | geonames_postal | C-31, 32 & D-10, Industrial Area, Meerut Road, Ghaziabad, Uttar Pradesh 201003, India (IND) | [India Post WEG24143 · Meerut Road](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 28.68292, 77.41406 | 6.536 |
| 3005497507 | geonames_postal | Plot No. 10 to 18, Pilerne Industrial Estate, Pilerne, Bardez, Goa 403511, India (IND) | [India Post WEG18520 · Saligao](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 15.54653, 73.78903 | 1.502 |
| 3004672766 | geonames_postal | Plot No S-7, Colvale Industrial Estate, Colvale-Bardez,, Goa, GA 403513, India (IND) | [India Post WEG18500 · Colvale](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 15.64506, 73.83642 | 2.621 |
| 3006370524 | geonames_postal | Srv. No. 167, Plot No. 164, 165/1, 165/2, 165/3, 168/215, 168/216, 168/234, Village Dabhel, Amaliya Daman, Dadra & Nagar Haveli and Daman & Diu 396210, India (IND) | [India Post WEG14833 · Daman](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 20.41708, 72.83742 | 0.608 |
| 3004819820 | geonames_postal | Plot No. 15-B, Phase 1-A, Verna Industrial Area, Verna, Salcette, Goa 403722, India (IND) | [India Post WEG06103 · Verna](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 15.34958, 73.93097 | 0.905 |
| 3002807979 | geonames_postal | Plot No. A-41, Industrial Area Phase-VIII A, S.A.S. Nagar, Mohali, Punjab 160071, India (IND) | [India Post WEG20275 · Sector 71  Chandigarh](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 30.70472, 76.72672 | 3.446 |
| 3008570863 | geonames_postal | Plot No.34A, Road No. 1, JN Pharma city, Parawada, Visakhapatnam, Andhra Pradesh 531021, India (IND) | [India Post WEG12511 · Paravada](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 17.62519, 83.07978 | 0.350 |
| 3009510975 | geonames_postal | Dhirubhai Ambani Life Sciences Centre, R-282 Ttc Area of MIDC, Thane Belapur Road, Rabale,, Navi Mumbai, Maharashtra 400701, India (IND) | [India Post WEG18933 · Ghansoli](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 19.12439, 72.99761 | 1.730 |
| 3004944629 | geonames_postal | Plot No. 8-A/2 and 8-B, TTC Industrial Area Kalwe Block, Village Dighe, Navi Mumbai, Maharashtra 400708, India (IND) | [India Post WEG18932 · Airoli](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 19.15231, 72.99464 | 0.219 |
| 3014362214 | geonames_postal | No 32, SIPCOT Industrial Complex, Phase I, Hosur, Tamil Nadu 635126, India (IND) | [India Post WEG21684 · Hosur Indl. Complex](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 12.76094, 77.79694 | 3.046 |
| 3002785310 | geonames_postal | Unit 8, Gaitula Chodavaram, Poosapatirega Mandal, Vizianagaram, Andhra Pradesh 535204, India (IND) | [India Post WEG12663 · Pusapatirega](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 18.09303, 83.55097 | 2.935 |
| 3030695079 | geonames_postal | Plot No. 113, Smart Industrial Park (SIP), Pithampur,, Indore, Madhya Pradesh 454774, India (IND) | [India Post WEG18085 · Pithampur III](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 22.62886, 75.61406 | 5.979 |
| 3009150119 | geonames_postal | Khata No. 845/713 and 1108/970/1, 34th KM, Tumkur Road, (NH 4) Teppada Begur, Nelamangala Taluk, Bengaluru, KA 562123, India (IND) | [India Post WEG15952 · Nelamangala](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 13.09572, 77.39325 | 10.843 |
| 3003978209 | geonames_postal | APIIC Industrial Estate, Gopalaipalli Village,, Nalgonda, Telangana 508254, India (IND) | [India Post WEG00217 · Narketpalli](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 17.20192, 79.19144 | 7.480 |
| 3004051616 | reviewed_site | Unit-V, Plot No. 68-70,73-91,95,96,260,261 I.D.A., Pashamylaram Village, Patancheru Mandal, Sangareddy, Telangana 502307, India (IND) | [India Post WEG00317 · IDA Pashamailaram](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 17.53428, 78.19433 | 0.844 |
| 3004021263 | reviewed_site | Unit-VI, Sy. No.329/39 & 329/47, Chitkul Village, Patancheru Mandal, Sanga Reddy District, Sangareddy, Telangana 502307, India (IND) | [OSM n5605051999 · Chitkul](https://www.openstreetmap.org/node/5605051999) | 17.5574271, 78.2227607 | 0.140 |
| 3014210753 | reviewed_site | Village Thanthewal, Ropar Road, Nalagarh, Solan, Himachal Pradesh 174101, India (IND) | [India Post WEG15405 · Nalagarh](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 31.04175, 76.71781 | 3.179 |
| 3004081307 | reviewed_site | L-139 to L-146, S-103 to S-105, S-107 to S-112, L-147 to L-147/1/2/3 L-147A, L-138, L-150, S-116, Verna Industrial Estate, Salcette, Goa 403722, India (IND) | [India Post WEG06103 · Verna](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 15.34958, 73.93097 | 2.381 |
| 3003973536 | reviewed_site | Wurmisweg, Kaiseraugst,  CH-4303, Switzerland (CHE) | [GeoNames 10391714 · Kaiseraugst Roche stop](https://www.geonames.org/10391714/) | 47.5383, 7.74062 | 0.064 |
| 3005430968 | reviewed_site | Village Swaraj Majra, P.O. Baddi, Tehsil-Nalagarh, Solan, Himachal Pradesh 173205, India (IND) | [India Post WEG15391 · Baddi](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 30.93936, 76.77564 | 2.985 |
| 3005254981 | reviewed_site | Sy. No. 317, 320, 321, 322, 323, 604 & 605, Rudraram (Village), Patancheru (Mandal),, Sangareddy District, Telangana 502329, India (IND) | [India Post WEG00339 · Rudraram](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 17.56361, 78.16631 | 0.042 |
| 3008316970 | reviewed_site | (FDF-2) H-12 & H-13, MIDC, Waluj, Chhatrapati Sambhajinagar, Maharashtra State 431136, India (IND) | [India Post WEG18266 · Bajaj Nagar Midc Waluj](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 19.83992, 75.24175 | 2.069 |
| 3008581988 | reviewed_site | Plot No. 9 &10 Indore Special Economic Zone, Phase II - Pithampur, District Dhar, Indore, Madhya Pradesh 454775, India (IND) | [India Post WEG18086 · Pithampur](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 22.61731, 75.68653 | 1.989 |
| 3012932394 | reviewed_site | Survey No. 621/E & 621/EE, Isnapur Village, Patancheru Mandal, Sangareddy, Telangana 502307, India (IND) | [OSM n5605051990 · Isnapur](https://www.openstreetmap.org/node/5605051990) | 17.5441251, 78.1978941 | 0.258 |
| 3000264888 | reviewed_site | 2100 Syntex Court, Mississauga, Ontario L5N 7K9, Canada (CAN) | [GeoNames CA L5N postal area](https://download.geonames.org/export/zip/CA.zip) | 43.5924, -79.7611 | 1.840 |
| 3007512701 | reviewed_site | (OTL), Plot No. 284-B, Bommasandra Jigani Link Road, Industrial Area, Anekal Taluk, Bangalore, Karnataka 560105, India (IND) | [India Post WEG03923 · Jigani](https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean) | 12.78697, 77.63631 | 6.214 |
| 3006419237 | us_census | 1500 Bull Lea Road, Suite 250, Lexington, Kentucky (KY) 40511, United States (USA) | [OSM n4175328909 · 1500 Bull Lea Road](https://www.openstreetmap.org/node/4175328909) | 38.0871281, -84.4909366 | 0.304 |
| 3004575449 | us_census | 11040 Roselle Street, San Diego, California (CA) 92121, United States (USA) | [OSM n596497984 · 11040 Roselle Street](https://www.openstreetmap.org/node/596497984) | 32.904356, -117.229824 | 0.058 |
| 1220747 | us_census | 110 Lake St, St. Albans, Vermont (VT) 05478, United States (USA) | [OSM n13069683924 · 110 Lake Street](https://www.openstreetmap.org/node/13069683924) | 44.8104306, -73.0877421 | 0.066 |
| 3003950641 | us_census | 7 Oser Ave., Hauppauge, New York (NY) 11788, United States (USA) | [OSM w308737016 · 7 Oser Avenue](https://www.openstreetmap.org/way/308737016) | 40.8150607, -73.2354507 | 0.160 |
| 3015434301 | us_census | 7555 Harmans Road, Harmans, Maryland (MD) 21077, United States (USA) | [OSM w563127560 · 7555 Harmans Road](https://www.openstreetmap.org/way/563127560) | 39.1507466, -76.7011984 | 0.323 |
| 3012304786 | us_census | 1405 Jefferson Hwy Ste B, New Orleans, Louisiana (LA) 70121, United States (USA) | [OSM w216732432 · 1405 Jefferson Highway](https://www.openstreetmap.org/way/216732432) | 29.9662426, -90.1434962 | 0.386 |
| 3000209996 | us_census | 21511 23rd Dr SE, Bothell, Washington (WA) 98021, United States (USA) | [OSM w682054948 · 21511 23rd Drive Southeast](https://www.openstreetmap.org/way/682054948) | 47.8028686, -122.2007213 | 0.086 |
| 1210513 | us_census | 170 Broad Street, New London, Connecticut (CT) 06320, United States (USA) | [OSM n8851534070 · 170 Broad Street](https://www.openstreetmap.org/node/8851534070) | 41.3588393, -72.1056125 | 0.019 |
| 2026154 | us_census | One Amgen Center Drive, Thousand Oaks, California (CA) 91320, United States (USA) | [OSM w381149638 · 1 Amgen Center Drive](https://www.openstreetmap.org/way/381149638) | 34.190742, -118.9203285 | 0.410 |
| 3004010371 | us_census | 7920 Elmbrook Drive, Ste 112, Dallas, Texas (TX) 75247, United States (USA) | [OSM w465042860 · 7920 Elmbrook Drive](https://www.openstreetmap.org/way/465042860) | 32.8190093, -96.8627578 | 0.150 |

## All hotspot distances

Distances to the study markers describe regional context only. No marker is reused as a factory coordinate. The Pearl River Delta spans multiple cities. Six verified address localities lie outside a 25 km circle around the single marker. Their coordinates and exception reasons are preserved rather than moving the points. No such exception was needed for either Indian basin.

### Patancheru–Bollaram Industrial Corridor

Marker 17.53, 78.26 · 10 factories · maximum 10.574 km

| FEI | FDA name | Reviewed location | km |
|---|---|---|---:|
| 3004021263 | Aurobindo Pharma Limited | [Chitkul in Sangareddy, not the Himalayan namesake. Reject PIN 502307.](https://www.geonames.org/1445648/)  | 5.090 |
| 3012932394 | Graviti Pharmaceuticals Private Limited | [Isnapuram alias Isnapur, Patancheru. Reject displaced PIN 502307.](https://www.geonames.org/10468914/)  | 6.563 |
| 1000623515 | Cohance Lifesciences Limited | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3004051616 | Apitoria Pharma Private Limited | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3006165229 | MSN Pharmachem Private Limited | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3008461619 | EUGIA PHARMA SPECIALITIES LIMITED | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3009864167 | GLAND PHARMA LIMITED | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3013914542 | OPTIMUS PHARMA PRIVATE LIMITED | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3026048557 | Anthea Pharma Private Limited | [Pashamylaram village in the IDA/EPIP corridor. Shared village point, individual plots unresolved. Reject PIN 502307.](https://www.openstreetmap.org/node/5605051989)  | 7.425 |
| 3005254981 | MSN Laboratories Private Limited | [Rudraram village, Patancheru. Reject displaced PIN 502329.](https://www.openstreetmap.org/node/5522739579)  | 10.574 |

### Baddi–Barotiwala–Nalagarh

Marker 30.96, 76.79 · 9 factories · maximum 12.796 km

| FEI | FDA name | Reviewed location | km |
|---|---|---|---:|
| 3004738570 | FDC Limited | [Bhud in Baddi tehsil, Solan for Khol-Bhud. No plot claim.](https://www.geonames.org/10734752/)  | 1.107 |
| 3012112224 | ACME GENERICS PRIVATE LIMITED | [Gurumajra post office locality (Guru Ka Majra, Solan). Davni industrial plot unresolved.](https://www.geonames.org/10732727/)  | 2.185 |
| 3006370533 | Alkem Laboratories Limited | [Thana, Solan. Matches Baddi PIN directory locality. Two nearby Thana entries, no plot claim.](https://www.geonames.org/10734605/)  | 2.345 |
| 3007187282 | PANACEA BIOTEC PHARMA LIMITED | [Malpur near Baddi. Adjacent same-name records about 2 km apart, village scale only.](https://www.geonames.org/10734751/)  | 2.350 |
| 3005430968 | Zydus Lifesciences Limited | [Baddi town for Swaraj Majra, PO Baddi. No independently identifiable plot.](https://www.openstreetmap.org/node/1523328983)  | 3.283 |
| 3005757050 | Glenmark Pharmaceuticals Limited | [Kishanpura, Solan on the Baddi–Nalagarh corridor.](https://www.geonames.org/10435913/)  | 4.617 |
| 3007517881 | Macleods Pharmaceuticals Limited | [Theda, Solan district (031), near Lodhimajra. Excludes Theda in Shimla district.](https://www.geonames.org/10435920/)  | 5.936 |
| 3010868532 | OXALIS LABS | [Theda, Solan district (031), near Lodhimajra. Excludes Theda in Shimla district.](https://www.geonames.org/10435920/)  | 5.936 |
| 3014210753 | Immacule Lifesciences Private Limited | [Thanthewal near Nalagarh, Solan. Two adjacent village records within 1 km.](https://www.geonames.org/10731070/)  | 12.796 |

### Pearl River Delta

Marker 22.75, 113.45 · 7 factories · maximum 98.346 km

| FEI | FDA name | Reviewed location | km |
|---|---|---|---:|
| 3017057933 | Akeso Biopharma Co., Ltd. | [Shennong Road (神农路) in Zhongshan Torch zone. Street segment centre only.](https://www.openstreetmap.org/way/1241135739)  | 22.202 |
| 3003548131 | Bostal Drug Delivery Co., Ltd. | [11 Kaiyuan Avenue, Guangzhou Science Park. Accelerator campus bounds centre, C2 unresolved.](https://www.openstreetmap.org/way/429567519) Guangzhou is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 45.379 |
| 3017231337 | Bio-Thera Solutions, Ltd. | [Bio-Thera (百奥泰生物制药股份有限公司), Yaotianhe Street, Huangpu. Site bounds centre.](https://www.openstreetmap.org/way/987030955) Guangzhou is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 51.169 |
| 3005599762 | Shenzhen Techdow Pharmaceutical Co., Ltd. | [Gaoxin Middle 1st (高新中一道), Nanshan. Street segment centre only.](https://www.openstreetmap.org/way/778460597) Shenzhen is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 54.622 |
| 3008654992 | Pharmadax (Foshan) Co., Ltd. | [Dachong village, Lishui, Nanhai. Industrial zone entrance also mapped nearby.](https://www.openstreetmap.org/node/2065806242) Foshan City is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 56.210 |
| 3011090684 | Hybio Pharmaceutical Co., Ltd. (Pingshan Factory) | [Hybio (深圳翰宇药业股份有限公司), Kengzi. Mapped site bounds centre.](https://www.openstreetmap.org/way/787316731) Shenzhen is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 97.359 |
| 3014772595 | Shenzhen Hepalink Pharmaceutical Group Co., Ltd. | [Hepalink park (海普瑞生物医药生态园) adjoining Rongtian Road, Kengzi. Site bounds centre.](https://www.openstreetmap.org/way/828671668) Shenzhen is in the wider Pearl River Delta. FDA locality is outside the 25 km marker circle. | 98.346 |

## Reproduction and credit

Run `python3 -m pipeline.geocode` to validate and summarize the snapshot offline. Run `python3 -m pipeline.geocode --refresh` after generating the current full registrations to download the bulk inputs and rebuild the snapshot. Single-site reviews are retained only for unchanged registrations. Shared Indian localities are matched again from the `HUBS` table in `pipeline/geocode.py`. A changed priority address needs fresh review. Use `--replay` for a network-free rebuild when those input files are cached. Rerun `python3 -m pipeline.build_data --spl-seconds 0` and `python3 -m pipeline.canada` to republish from source caches. Run `python3 -m unittest discover -s tests` to check the frozen release. Refreshing coordinates does not perform a new independent audit.

The government-only build retains EPA and Census points only. Its audit statistics use only EPA comparisons to Census. The alternative product selection includes 38 FEIs absent from the full snapshot. Those remain unlocated. Public files contain no address hashes or geocoder queries.

[GeoNames](https://www.geonames.org/) and the EEA extract are credited under CC BY 4.0. [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). US Census and EPA government data are generally public domain. Postal checks use India Post GIS via DataMeet and Purushottam Mohanty. The UK postcode check uses Postcodes.io, with [ONS, Ordnance Survey and Royal Mail attribution](https://postcodes.io/docs/licensing/). Dutch address references use Kadaster BAG via PDOK. The German industrial parks publish their own gate and street coordinates, linked above.
