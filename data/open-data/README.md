# Open data for ArborGIS

Real, openly licensed data, prepared on 14 November 2026 and checked against the rules of ArborGIS's importers.
Import both files from the Admin Panel while signed in as an administrator.

> **Status: already imported into the `arborgis` database on 14 November 2026, in two rounds.** Both ran through the
> API as a temporary "Open Data Import" account, which was deactivated after each round.
>
> 1. These two files: 479 verified tree records and the published map layer "Provinces of the Philippines".
> 2. A second round, described [below](#second-import-more-species-and-plant-observations): 42 more tree species,
>    2,061 verified tree records and 7 "Plant observations" map layers with 17,370 points.
>
> Later additions, through the same API and account: [species photos](#species-photos-68) (16 November 2026) and
> [species text and flowering/fruiting months](#species-text-and-flowering-and-fruiting-months) (23 November 2026).
>
> Don't import these files into the same database again: the tree importer would add the trees a second time. To
> copy all of this data to another database, for example a deployment, back up the `arborgis` database and restore
> it there (pgAdmin 4 → Backup / Restore).

| File | Contents | Import with |
| --- | --- | --- |
| `gbif-trees.geojson` | 479 real observations of 18 catalog species in the Philippines | Admin Panel → Tree records → **Import** |
| `ph-provinces.geojson` | 87 province boundaries (2020) | Admin Panel → Map layers → **Import layer** |

## How to import

**Tree observations**

1. Admin Panel → **Tree records** → **Import**, then choose `gbif-trees.geojson`.
2. Tick **Mark imported trees as verified**.
3. Click **Check file**. It should report *479 of 479 rows are valid*. Then click **Import 479 trees**.

**Province boundaries**

1. Admin Panel → **Map layers** → **Import layer**, then choose `ph-provinces.geojson`.
2. Fill in:
   - Layer name: `Provinces of the Philippines`
   - Category: *Administrative boundary*
   - Name attribute: `shapeName`
   - Source / attribution: `NAMRIA / PSA via OCHA Philippines and geoBoundaries (2020) – CC BY 3.0 IGO`
3. Click **Import as draft**, then **Publish** the layer so it appears on the public map.

## Sources and selection

### Tree observations: GBIF.org

**Query.** Taken from the GBIF occurrence search API (https://www.gbif.org) on 14 November 2026 with these filters:
- country: Philippines
- species: the 26 catalog species, matched to GBIF's accepted names, synonyms included
- record type: human observations from 2000 to 2026
- location: no geospatial issues, accurate to 1 km or better

**Kept (479):**
- 465 iNaturalist research-grade observations. The community agreed on each identification, and each is a wild,
  not cultivated, individual.
- 14 Pl@ntNet observations whose species name was validated.

**Left out:**
- 53 "Pl@ntNet automatically identified occurrences". These were identified only by the AI model and never reviewed by
  people, so they should not be imported as verified.
- 9 duplicates: the same species, place and date.

**Species with no qualifying records:** Almaciga, Pili, Apitong, Falcata, Ipil, Yakal, Mahogany and Philippine teak.

**What each record keeps:**
- Notes: the GBIF occurrence number and link, the observation date, the location accuracy, the observer (rights
  holder) and the license.
- Origin: *Naturally grown* for iNaturalist research-grade records; *Unknown* for the rest.

**Licenses:**
- CC BY-NC 4.0: 422 records. These must not be used commercially.
- CC BY 4.0: 48 records.
- CC0 1.0: 9 records.

Credit the observers named in each record.

### Province boundaries: geoBoundaries

- **Dataset:** geoBoundaries gbOpen PHL ADM2 (simplified geometry), 87 units.
- **Origin:** 2020 boundaries from NAMRIA and the Philippine Statistics Authority, distributed by OCHA Philippines.
- **License:** CC BY 3.0 IGO. Credit "NAMRIA / PSA via OCHA Philippines and geoBoundaries".
- **Change made:** coordinates rounded to 5 decimal places (about 1 m).
- **Reference:** Runfola, D. et al. (2020). geoBoundaries: A global database of political administrative boundaries.
  *PLoS ONE* 15(4): e0231866.

## Second import: more species and plant observations

Imported on 14 November 2026 at the user's request to add more real data. It uses the same source and quality bar
as the first import.

**Download.** All plant observations in the Philippines on GBIF.org that meet the quality bar: 20,459 records of
1,602 species.

**Quality bar:**
- iNaturalist research-grade observations, plus Pl@ntNet observations with a validated name;
- observed from 2000 to 2026;
- location accurate to 1 km or better, with no geospatial issues.

### New tree species (42) and tree records (2,061)

**Which species were added.** True trees with at least 10 qualifying observations: woody plants with a trunk,
small trees included. Left out:
- palms, bananas, papaya, pandans, bamboos, tree ferns and shrubs;
- species whose origin or Filipino name could not be stated with confidence (for example Rimas, Santol and
  Alagaw).

**Species added:** Mangga, Langka, Malunggay, Bayabas, Aratiles, Kamias, Balimbing, Atis, Guyabano, Abokado, Kasoy,
Sampalok, Kakaw, Alim, Binunga, Botong, Bangkoro, Malubago, Hauili, Tibig, Hagimit, Tangisang-bayawak, Bagras,
Lubi-lubi (endemic), Bakauan bato, Bakauan babae, African tulip, Ipil-ipil, Fire tree, Neem, Golden shower, Cook pine,
Calabash tree, Auri, Paper mulberry, Indian mast tree, Rubber fig, Cockspur coral tree, Kalachuchi, White
frangipani, Orchid tree and Bo tree.

**Basic profile of each species (published):**

| Field | Source |
| --- | --- |
| Scientific name, authority and family | GBIF Backbone Taxonomy |
| IUCN Red List category | IUCN, via GBIF |
| Introduced status | Checked against GRIIS Philippines (Global Register of Introduced and Invasive Species) |
| *Invasive* (Ipil-ipil and African tulip only) | IUCN ISSG list of "100 of the World's Worst Invasive Alien Species" |
| Common and local names | General references |

Each profile's "Data sources" field records this. Description, identification traits and more local names are
still for an expert to add.

**Tree records:** the qualifying observations of these species, imported as verified. Each record's notes keep the
GBIF link, date, observer and license, as in the first import.

### Plant observation layers (17,370 points)

These are every other qualifying observation:
- herbs, shrubs, vines, ferns, palms;
- trees not in the catalog.

**Not tree records.** They are published as 7 map layers in the category *Other*, for context only. They are not
tree records, so tree statistics, carbon figures and the choropleth do not count them.

**Layers.** Each layer is limited to 5,000 points, so the points are split by region:

| Layer | Points |
| --- | --- |
| Metro Manila | 2,254 |
| North & Central Luzon | 1,638 |
| Southern Luzon (CALABARZON, MIMAROPA, Bicol) | 3,878 |
| Visayas | 2,542 |
| Davao del Norte, Davao de Oro & Davao Oriental | 3,844 |
| Davao del Sur & Davao Occidental | 1,995 |
| Rest of Mindanao | 1,219 |

The region was worked out from the province boundaries. The province itself is not stored with the points.

**What each point keeps:** the scientific name, family, observation date, observer, license and GBIF link.

**Left out:**
- the 488 observations of the 26 original catalog species, already imported as trees;
- 540 duplicates (same name, place and date).

**Licenses** are the same as in the first import: mostly CC BY-NC 4.0, so non-commercial use only, and the
observers must be credited.
## Species photos (68)

Added on 16 November 2026: one real photo for every species in the catalog. Each was uploaded through the
species-photo API with the photographer and license as its credit and a link to the original as its caption. Both
appear in the photo viewer on the species page.

### Sources

| Source | Photos | Licenses |
| --- | --- | --- |
| Wikimedia Commons: the species' main image on Wikidata | 52 | CC BY-SA 2.0–4.0 (27), CC BY 2.0–3.0 (17), CC0 (4), public domain (4) |
| iNaturalist research-grade observations with an open license | 16 (15 photographed in the Philippines) | CC BY-NC (13), CC BY (2), CC0 (1) |

### How the photos were checked

Every photo was looked at before upload. Replaced with photos of real plants:

- 8 drawings (old botanical illustrations);
- 1 painting on a postage stamp;
- 1 picture of sea shells: *Ficus variegata* is also the name of a sea snail, and Wikidata had matched the snail;
- 2 photos whose identification looked doubtful.

Four replacements that showed only seedlings or buds were swapped for clearer pictures. The part label on each photo
(whole tree, leaf, flower, fruit or bark) was set from what the photo shows.

### Licenses

- CC BY-SA photos: their license must be kept with them, as it is.
- CC BY-NC photos: non-commercial use only.
- Every photo: credit the photographer, which ArborGIS does in the photo viewer.
## Species text and flowering and fruiting months

Added on 23 November 2026 through the species API (`PUT /api/species/:id`). The database was backed up first, and
the temporary "Open Data Import" account was deactivated afterwards.

**Only empty fields were filled.** Text an expert had already written was kept, and so was everything else on each
species: names, traits, look-alikes and their notes, status.

### What was filled (48 species)

| Field | Species with it before | After |
| --- | --- | --- |
| Description | 26 | 67 |
| How to recognise it | 26 | 61 |
| Habitat | 26 | 56 |
| Uses | 26 | 58 |
| Propagation | 4 | 13 |
| Maximum height | 26 | 59 |
| Flowering months | 2 | 15 |
| Fruiting months | 0 | 15 |

All counts are out of 68 species.

### Sources

**Text: English Wikipedia (CC BY-SA 4.0)**, retrieved on 23 November 2026. The article for each scientific name was
used, with redirects followed: for example, *Mangifera indica* leads to "Mango" and *Talipariti tiliaceum* to
"Hibiscus tiliaceus". For *Ficus variegata*, whose name also belongs to a sea snail, the article "Ficus variegata
(plant)" was used. Text was shortened at a sentence end. Each field comes from a part of the article:

| Field | Taken from |
| --- | --- |
| Description | The first two paragraphs |
| How to recognise it | The "Description" section |
| Habitat | "Distribution and habitat", "Habitat" or "Distribution" |
| Uses | "Uses" |
| Propagation | A "Propagation" section, or only the propagation sentences of "Cultivation" |
| Maximum height | The height the article gives in its first paragraphs or its "Description" |

Each species' "Data sources" field names its article, with a link and the license. The species page shows these as
links.

**Flowering and fruiting months: iNaturalist.** These come from research-grade observations in the Philippines
(place 6873) that were annotated with "Flowers" or "Fruits or Seeds".
- A month counts only when at least two observations show flowers, or fruits, in it.
- Annotated observations are still few, so other months may also be in season. The species page says so.
- These months now fill the Seed calendar (Conservation → Seed calendar).

### Cook pine photo

The Cook pine reference photo was a coastal view of New Caledonia. Its trees were too small to see on the new photo
markers on the map.

It was replaced with iNaturalist observation 326126069 from Baguio, which shows the whole tree:
- photographer: Nate Sprague;
- license: CC BY-NC.

### Still missing, and why

**Not found in structured open data**
- **Identification traits for 42 species** (leaf, bark, flowers, fruit). Without them these species cannot be found
  with Identify → key. Experts see this as "Species profiles to complete" on their dashboard.
- **Wood density** (1 of 68 species): carbon estimates use 0.57 g/cm³ in the meantime.
- **Elevation range** (20 of 68 species).
- **One description**: *Ficus minahassae* (Hagimit) has no Wikipedia article.

**Only the people who use ArborGIS can create**
- tree measurements;
- planting sites and seedling batches;
- events;
- incident reports.

No open dataset describes this organisation's own field work, so none was invented.
