import type { ArticleCategory } from '../../../../shared/constants.js';

export interface SeedArticle {
  slug: string;
  title: string;
  summary: string;
  category: ArticleCategory;
  body: string;
}

export const SEED_ARTICLES: SeedArticle[] = [
  {
    slug: 'how-to-measure-a-tree',
    title: 'How to measure a tree: DBH, height and crown',
    category: 'guide',
    summary: 'Standard field methods for consistent measurements that make growth and carbon estimates comparable.',
    body: `Consistent measurements are what turn individual observations into useful monitoring data. Use the same method every visit.

## Diameter at breast height (DBH)

DBH is the trunk diameter **1.3 m above the ground**.

- On a slope, measure from the **uphill** side.
- On a leaning tree, measure 1.3 m along the trunk, on the underside of the lean.
- If the tree has **buttresses** at 1.3 m, measure 30 cm above the point where the buttresses end.
- If the trunk **forks below 1.3 m**, measure each stem as a separate tree.
- With an ordinary measuring tape, measure the **circumference** and divide by π (3.1416). A diameter tape (D-tape) does this for you.

## Total height

1. Walk away from the tree until you can see the top – roughly a distance equal to the tree height.
2. Use a clinometer or hypsometer, or the **stick method**: hold a stick at arm's length so that its length above your hand equals your arm's reach, then move until the stick spans the tree from base to top. Your distance to the tree approximates its height.
3. Record height to the nearest 0.5 m.

## Crown width

Measure the crown spread twice at right angles (north–south and east–west) and record the **average**.

## Good habits

- Mark the DBH point with paint or the ArborGIS tag so the next visit measures the same spot.
- Note the date, health and anything unusual – flowers, fruits, pests or damage.
- Take one photo of the whole tree and one close-up of leaves, bark or fruit each visit.`,
  },
  {
    slug: 'philippine-laws-protecting-trees',
    title: 'Philippine laws that protect trees and forests',
    category: 'law',
    summary: 'An overview of the main national laws on forests, wildlife, protected areas and tree planting.',
    body: `Several national laws protect trees in the Philippines. This overview is for education only – always consult the full text and your local DENR office (CENRO/PENRO) or LGU environment office for specific cases.

## Revised Forestry Code – Presidential Decree No. 705 (1975)

The basic law on the management and use of forest lands. Cutting, gathering or collecting timber from public forest lands without the required authority is penalised.

## Presidential Decree No. 953 (1976)

Requires the planting of trees in certain places and penalises the unauthorised cutting, destruction or injury of trees and plants in public places such as roads, parks and plazas.

## Wildlife Resources Conservation and Protection Act – Republic Act No. 9147 (2001)

Covers wild flora and fauna. Collecting, trading or transporting threatened species without a permit is prohibited, and penalties are heavier for species in higher threat categories. DENR publishes the national list of threatened plants through administrative orders (e.g. DAO 2017-11).

## Protected areas – RA 7586 (NIPAS Act, 1992) as amended by RA 11038 (E-NIPAS Act, 2018)

Establish the National Integrated Protected Areas System. Activities inside protected areas are regulated by each area's management plan and Protected Area Management Board.

## Arbor Day Act of 2012 – Republic Act No. 10176

Revives the annual celebration of Arbor Day through local government units and encourages citizens to plant and care for trees.

## National Greening Program

Executive Order No. 26 (2011) launched the National Greening Program; Executive Order No. 193 (2015) expanded it as the Enhanced NGP to rehabilitate remaining unproductive, denuded and degraded forest lands.

## Before cutting or moving a tree

Cutting, pruning or earth-balling trees – including on private land or in public places – generally requires a permit from DENR and coordination with the LGU. When in doubt, ask your CENRO first.`,
  },
  {
    slug: 'why-plant-native-trees',
    title: 'Why native trees? Choosing species for restoration',
    category: 'conservation',
    summary: 'Native and endemic species support wildlife, suit local conditions and make restoration last.',
    body: `For decades many reforestation projects relied on a few fast-growing exotic species such as mahogany, gmelina and mangium. They produce wood quickly but support far less wildlife and can crowd out native vegetation.

## Benefits of native species

- **Biodiversity** – native trees feed and shelter the birds, bats and insects that evolved with them, which in turn disperse seeds and pollinate flowers.
- **Resilience** – species adapted to the local climate, soils and typhoons tend to survive better over the long term.
- **Conservation** – planting threatened natives such as narra, yakal or almaciga builds new populations.

## Rainforestation

Rainforestation farming, developed in the Philippines in the early 1990s at what is now Visayas State University, mixes native forest trees (including dipterocarps) with fruit trees. It restores forest structure while giving farmers income.

## Right tree, right place

- **Mangroves** belong only where mangroves grew before – planting seedlings on mudflats or seagrass beds usually fails.
- **Beach forest** species (talisay, bitaog, agoho, bani) suit sandy coasts.
- **Dipterocarps** need partial shade when young; plant them under nurse trees.
- **Benguet pine** belongs in the Cordillera highlands.

Use the ArborGIS planting recommender to see suitable native species for any location, based on elevation, habitat and nearby verified records.`,
  },
  {
    slug: 'using-the-identification-key',
    title: 'Identifying a tree with the interactive key',
    category: 'guide',
    summary: 'Which features to look at, and how to get reliable results from the multi-access key.',
    body: `The ArborGIS identification key lets you answer questions in any order. Every answer narrows the list of candidate species.

## Start with the easiest features

1. **Leaf type** – is each leaf a single blade (simple), or divided into leaflets (compound)? Look for the bud: a leaf has a bud at its base, a leaflet does not.
2. **Leaf arrangement** – are the leaves alternate, in opposite pairs, or in whorls?
3. **Sap** – make a tiny scratch on a twig or the bark. White latex, yellow latex, red sap or resin are strong clues.
4. **Fruit** – pods, winged fruits, figs, cones and mangrove propagules narrow the list quickly.

## Tips for reliable results

- Answer only what you can see clearly; skip the rest.
- Look at several leaves – shade leaves are often larger than sun leaves.
- Species with a ✓ next to every answered feature are the best matches; check their profile photos and look-alike notes.
- When unsure, record the tree as **unidentified** with good photos. An expert validator will review it.`,
  },
  {
    slug: 'mother-trees-and-wildlings',
    title: 'Mother trees and wildlings: sourcing native seedlings',
    category: 'conservation',
    summary: 'How to recognise good seed sources and collect native planting material responsibly.',
    body: `Healthy native seedlings start with good **mother trees** – mature, healthy trees that flower and fruit regularly.

## Choosing a mother tree

- Mature and vigorous, with a healthy crown and no serious pests or damage.
- Good form (a straight trunk for timber species).
- Part of a population of the same species, so seeds are cross-pollinated and genetically diverse.

Tag these trees as **mother trees** in ArborGIS. The seed calendar then shows which species are flowering or fruiting in a given month.

## Seeds

Many dipterocarps produce **recalcitrant seeds** that lose viability within days. Collect fallen seeds as soon as they drop, keep them shaded and moist, and sow them immediately.

## Wildlings

Wildlings are naturally germinated seedlings under the mother tree. Collect only where they are abundant, lift them with soil around the roots, and harden them in a shaded nursery before planting. Check with DENR whether a permit is needed, especially inside protected areas and for threatened species.`,
  },
  {
    slug: 'assessing-trees-after-a-typhoon',
    title: 'After a typhoon: assessing tree damage safely',
    category: 'guide',
    summary: 'A quick, safe routine for recording storm damage with the ArborGIS rapid assessment mode.',
    body: `Typhoons damage thousands of trees every year. Fast, consistent assessment helps LGUs and DENR prioritise hazards and replanting.

## Safety first

- Stay away from **power lines** and trees touching them – report these to the electric cooperative immediately.
- Do not stand under hanging or broken branches.
- Do not cut fallen trees yourself in public places; coordinate with your LGU and DENR.

## Using rapid assessment mode

1. Open **Monitoring → Rapid assessment** and enter a label such as the typhoon name.
2. On the map, tap each tree and choose one condition:
   - **No damage**
   - **Damaged** – broken branches, stripped leaves
   - **Leaning / hazard** – could fall on people, roads or buildings
   - **Fallen**
   - **Dead**
3. Add a photo when the damage is serious.

ArborGIS records each assessment as a measurement with the typhoon label, so you can map all damaged trees for that event and track their recovery.`,
  },
];
