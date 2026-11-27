/**
 * Domain vocabulary shared by the API, the database CHECK constraints and the web UI.
 * When you change a list here, add a migration that updates the matching CHECK constraint.
 */

export const APP_NAME = 'ArborGIS';

/** Geographic extent accepted for records (Philippine territory incl. the Kalayaan Island Group). */
export const PH_BOUNDS = { minLat: 4.0, maxLat: 21.5, minLng: 114.0, maxLng: 127.0 } as const;
export const PH_CENTER: [number, number] = [12.3, 122.6];

/** Grid size (degrees, ≈5.5 km) used to generalise locations of sensitive species for the public. */
export const MASK_GRID_DEG = 0.05;
/** Default wood density (g/cm³) for tropical Asian trees when a species value is unknown (Reyes et al. 1992). */
export const DEFAULT_WOOD_DENSITY = 0.57;

// ── Users ────────────────────────────────────────────────────────────────────
export const ROLES = ['contributor', 'monitor', 'expert', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  contributor: 'Contributor',
  monitor: 'Field monitor',
  expert: 'Expert validator',
  admin: 'Administrator',
};
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  contributor: 'Records sightings, reports incidents, joins events and adopts trees.',
  monitor: 'Registers and measures trees, manages planting sites, events and incidents.',
  expert: 'Verifies identifications and maintains the species catalog and articles.',
  admin: 'Full access, including users, map layers and the audit log.',
};

/** Staff roles may see exact coordinates of sensitive species and access field-management tools. */
export const STAFF_ROLES: readonly Role[] = ['monitor', 'expert', 'admin'];
export const isStaff = (role: Role | null | undefined): boolean => !!role && STAFF_ROLES.includes(role);
export const hasRole = (role: Role | null | undefined, ...allowed: Role[]): boolean =>
  !!role && (role === 'admin' || allowed.includes(role));

// ── Species ──────────────────────────────────────────────────────────────────
export const SPECIES_ORIGINS = ['endemic', 'native', 'introduced', 'invasive'] as const;
export type SpeciesOrigin = (typeof SPECIES_ORIGINS)[number];
export const SPECIES_ORIGIN_LABELS: Record<SpeciesOrigin, string> = {
  endemic: 'Endemic',
  native: 'Native',
  introduced: 'Introduced',
  invasive: 'Invasive',
};
export const SPECIES_ORIGIN_HINTS: Record<SpeciesOrigin, string> = {
  endemic: 'Found naturally only in the Philippines',
  native: 'Occurs naturally in the Philippines and elsewhere',
  introduced: 'Brought in from another region',
  invasive: 'Introduced and spreading at the expense of native vegetation',
};

export const IUCN_STATUSES = ['CR', 'EN', 'VU', 'NT', 'LC', 'DD', 'EW', 'EX'] as const;
export type IucnStatus = (typeof IUCN_STATUSES)[number];
export const IUCN_LABELS: Record<IucnStatus, string> = {
  EX: 'Extinct',
  EW: 'Extinct in the Wild',
  CR: 'Critically Endangered',
  EN: 'Endangered',
  VU: 'Vulnerable',
  NT: 'Near Threatened',
  LC: 'Least Concern',
  DD: 'Data Deficient',
};

export const DENR_STATUSES = ['CR', 'EN', 'VU', 'OTS'] as const;
export type DenrStatus = (typeof DENR_STATUSES)[number];
export const DENR_LABELS: Record<DenrStatus, string> = {
  CR: 'Critically Endangered',
  EN: 'Endangered',
  VU: 'Vulnerable',
  OTS: 'Other Threatened Species',
};

export const HABITATS = [
  'lowland_forest',
  'montane_forest',
  'pine_forest',
  'mangrove',
  'beach_forest',
  'limestone_forest',
  'ultramafic_forest',
  'riparian',
  'urban',
] as const;
export type Habitat = (typeof HABITATS)[number];
export const HABITAT_LABELS: Record<Habitat, string> = {
  lowland_forest: 'Lowland forest',
  montane_forest: 'Montane / mossy forest',
  pine_forest: 'Pine forest',
  mangrove: 'Mangrove',
  beach_forest: 'Beach forest',
  limestone_forest: 'Limestone / karst forest',
  ultramafic_forest: 'Ultramafic forest',
  riparian: 'Riverbank (riparian)',
  urban: 'Urban, roadside & agroforestry',
};

export const USES = [
  'timber',
  'medicinal',
  'food',
  'ornamental',
  'shade',
  'coastal_protection',
  'agroforestry',
  'resin',
  'cultural',
  'fuelwood',
] as const;
export type SpeciesUse = (typeof USES)[number];
export const USE_LABELS: Record<SpeciesUse, string> = {
  timber: 'Timber',
  medicinal: 'Medicinal',
  food: 'Food',
  ornamental: 'Ornamental',
  shade: 'Shade & urban greening',
  coastal_protection: 'Coastal protection',
  agroforestry: 'Agroforestry',
  resin: 'Resin & oils',
  cultural: 'Cultural',
  fuelwood: 'Fuelwood',
};

/** Characters used by the multi-access identification key. */
export const KEY_TRAITS = {
  leaf_type: {
    label: 'Leaf type',
    question: 'How is a single leaf built?',
    options: {
      simple: 'Simple – one blade',
      pinnate: 'Pinnately compound – leaflets along a stalk',
      bipinnate: 'Bipinnately compound – feathery, twice divided',
      palmate: 'Palmate / trifoliate – leaflets from one point',
      needle: 'Needles or scale-like',
    },
  },
  leaf_arrangement: {
    label: 'Leaf arrangement',
    question: 'How are leaves arranged on the twig?',
    options: { alternate: 'Alternate', opposite: 'Opposite (in pairs)', whorled: 'Whorled (3 or more per node)' },
  },
  leaf_margin: {
    label: 'Leaf edge',
    question: 'What does the leaf edge look like?',
    options: { entire: 'Smooth (entire)', toothed: 'Toothed', lobed: 'Lobed', wavy: 'Wavy' },
  },
  leaf_size: {
    label: 'Leaf size',
    question: 'How long is a leaf (or leaflet)?',
    options: {
      small: 'Small – under 5 cm',
      medium: 'Medium – 5 to 15 cm',
      large: 'Large – 15 to 30 cm',
      very_large: 'Very large – over 30 cm',
    },
  },
  bark: {
    label: 'Bark',
    question: 'What is the bark like?',
    options: { smooth: 'Smooth', fissured: 'Fissured / furrowed', flaky: 'Flaky or peeling', rough: 'Rough / scaly' },
  },
  exudate: {
    label: 'Sap',
    question: 'What oozes out of a small cut in the bark?',
    options: {
      none: 'Nothing noticeable',
      white_latex: 'White latex',
      yellow_latex: 'Yellow latex',
      clear_resin: 'Clear or whitish resin',
      red_sap: 'Red sap',
    },
  },
  flower_color: {
    label: 'Flower colour',
    question: 'What colour are the flowers?',
    options: {
      white: 'White',
      cream: 'Cream / greenish',
      yellow: 'Yellow',
      orange: 'Orange',
      red: 'Red',
      pink: 'Pink',
      purple: 'Purple / lilac',
      none: 'No flowers (cone-bearing)',
    },
  },
  fruit_type: {
    label: 'Fruit',
    question: 'What kind of fruit or seed does it have?',
    options: {
      pod: 'Pod (bean-like)',
      winged: 'Winged fruit or seed',
      capsule: 'Dry capsule that splits open',
      berry: 'Fleshy berry, many seeds',
      drupe: 'Fleshy fruit with one stone',
      nut: 'Hard nut',
      fig: 'Fig',
      cone: 'Cone or cone-like',
      propagule: 'Propagule (pencil-like seedling)',
    },
  },
  trunk: {
    label: 'Trunk & roots',
    question: 'Any distinctive trunk or root features?',
    options: {
      buttressed: 'Buttress roots',
      stilt_roots: 'Stilt / prop roots',
      pneumatophores: 'Breathing roots from the mud',
      aerial_roots: 'Hanging aerial roots',
      straight: 'Tall straight bole',
      tiered: 'Tiered, horizontal branches',
    },
  },
  habitat: {
    label: 'Habitat',
    question: 'Where is the tree growing?',
    options: HABITAT_LABELS,
  },
} as const satisfies Record<string, { label: string; question: string; options: Record<string, string> }>;

export type KeyTrait = keyof typeof KEY_TRAITS;
export const KEY_TRAIT_IDS = Object.keys(KEY_TRAITS) as KeyTrait[];
/** All traits stored per species (key characters + uses). */
export const SPECIES_TRAITS = [...KEY_TRAIT_IDS, 'use'] as const;
export type SpeciesTrait = (typeof SPECIES_TRAITS)[number];

export const traitOptions = (trait: SpeciesTrait): Record<string, string> =>
  trait === 'use' ? USE_LABELS : KEY_TRAITS[trait].options;

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

// ── Trees & monitoring ───────────────────────────────────────────────────────
export const TREE_ORIGINS = ['planted', 'natural', 'unknown'] as const;
export type TreeOrigin = (typeof TREE_ORIGINS)[number];
export const TREE_ORIGIN_LABELS: Record<TreeOrigin, string> = {
  planted: 'Planted',
  natural: 'Naturally grown',
  unknown: 'Unknown',
};

export const TREE_STATUSES = ['alive', 'dead', 'fallen', 'removed'] as const;
export type TreeStatus = (typeof TREE_STATUSES)[number];
export const TREE_STATUS_LABELS: Record<TreeStatus, string> = {
  alive: 'Alive',
  dead: 'Dead (standing)',
  fallen: 'Fallen',
  removed: 'Removed / cut',
};

export const VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  pending: 'Awaiting review',
  verified: 'Verified',
  rejected: 'Rejected',
};

export const ID_METHODS = ['manual', 'key', 'photo', 'expert', 'import'] as const;
export type IdMethod = (typeof ID_METHODS)[number];
export const ID_METHOD_LABELS: Record<IdMethod, string> = {
  manual: 'Recognised by the recorder',
  key: 'Interactive identification key',
  photo: 'Photo identification',
  expert: 'Identified by an expert',
  import: 'Imported dataset',
};

export const LOCATION_SOURCES = ['gps', 'photo', 'map', 'manual', 'import'] as const;
export type LocationSource = (typeof LOCATION_SOURCES)[number];
export const LOCATION_SOURCE_LABELS: Record<LocationSource, string> = {
  gps: 'Device GPS',
  photo: 'Photo location (EXIF)',
  map: 'Picked on map',
  manual: 'Typed coordinates',
  import: 'Imported',
};

export const HEALTH_STATES = ['healthy', 'stressed', 'diseased', 'damaged', 'dead'] as const;
export type HealthState = (typeof HEALTH_STATES)[number];
export const HEALTH_LABELS: Record<HealthState, string> = {
  healthy: 'Healthy',
  stressed: 'Stressed',
  diseased: 'Diseased',
  damaged: 'Damaged',
  dead: 'Dead',
};

export const PHENOLOGY_STAGES = ['flowering', 'fruiting', 'flushing', 'leafless'] as const;
export type PhenologyStage = (typeof PHENOLOGY_STAGES)[number];
export const PHENOLOGY_LABELS: Record<PhenologyStage, string> = {
  flowering: 'Flowering',
  fruiting: 'Fruiting',
  flushing: 'New leaves',
  leafless: 'Leafless',
};

export const THREATS = [
  'illegal_cutting',
  'kaingin',
  'fire',
  'pests',
  'disease',
  'typhoon_damage',
  'encroachment',
  'vandalism',
  'other',
] as const;
export type Threat = (typeof THREATS)[number];
export const THREAT_LABELS: Record<Threat, string> = {
  illegal_cutting: 'Illegal cutting',
  kaingin: 'Kaingin (slash-and-burn)',
  fire: 'Fire',
  pests: 'Pests',
  disease: 'Disease',
  typhoon_damage: 'Typhoon damage',
  encroachment: 'Encroachment / construction',
  vandalism: 'Vandalism / nailing',
  other: 'Other',
};

/** Quick condition codes used by the post-typhoon rapid assessment mode. */
export const RAPID_CONDITIONS = ['no_damage', 'damaged', 'hazard', 'fallen', 'dead'] as const;
export type RapidCondition = (typeof RAPID_CONDITIONS)[number];
export const RAPID_CONDITION_LABELS: Record<RapidCondition, string> = {
  no_damage: 'No damage',
  damaged: 'Damaged',
  hazard: 'Leaning / hazard',
  fallen: 'Fallen',
  dead: 'Dead',
};

export const PHOTO_PARTS = ['whole', 'leaf', 'bark', 'flower', 'fruit', 'seed', 'other'] as const;
export type PhotoPart = (typeof PHOTO_PARTS)[number];
export const PHOTO_PART_LABELS: Record<PhotoPart, string> = {
  whole: 'Whole tree',
  leaf: 'Leaf',
  bark: 'Bark',
  flower: 'Flower',
  fruit: 'Fruit',
  seed: 'Seed',
  other: 'Other',
};
export const MAX_PHOTOS_PER_UPLOAD = 6;

// ── Planting sites ───────────────────────────────────────────────────────────
export const SITE_PROGRAMS = ['ngp', 'lgu', 'school', 'community', 'private', 'other'] as const;
export type SiteProgram = (typeof SITE_PROGRAMS)[number];
export const SITE_PROGRAM_LABELS: Record<SiteProgram, string> = {
  ngp: 'National Greening Program',
  lgu: 'Local government',
  school: 'School / university',
  community: 'Community / NGO',
  private: 'Private',
  other: 'Other',
};

// ── Incidents ────────────────────────────────────────────────────────────────
export const INCIDENT_TYPES = [
  'illegal_cutting',
  'kaingin',
  'fire',
  'pest_outbreak',
  'disease',
  'typhoon_damage',
  'encroachment',
  'vandalism',
  'other',
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];
export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  illegal_cutting: 'Illegal cutting',
  kaingin: 'Kaingin (slash-and-burn)',
  fire: 'Fire',
  pest_outbreak: 'Pest outbreak',
  disease: 'Tree disease',
  typhoon_damage: 'Typhoon / storm damage',
  encroachment: 'Encroachment / construction',
  vandalism: 'Vandalism',
  other: 'Other',
};
export const INCIDENT_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];
export const INCIDENT_SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};
export const INCIDENT_STATUSES = ['submitted', 'verified', 'in_progress', 'resolved', 'rejected'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  submitted: 'Submitted',
  verified: 'Verified',
  in_progress: 'Action in progress',
  resolved: 'Resolved',
  rejected: 'Rejected',
};
export const OPEN_INCIDENT_STATUSES: readonly IncidentStatus[] = ['submitted', 'verified', 'in_progress'];

// ── Publishing ───────────────────────────────────────────────────────────────
/** Public content moves draft → published → unpublished. Only published content reaches the Public Portal. */
export const PUBLISH_STATUSES = ['draft', 'published', 'unpublished'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];
export const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
};
export const PUBLISH_STATUS_HINTS: Record<PublishStatus, string> = {
  draft: 'Not public yet – waiting to be reviewed and published by an administrator.',
  published: 'Visible to everyone on the public portal.',
  unpublished: 'Taken off the public portal. Publish it again to make it visible.',
};

/** Content types with a publishing workflow. */
export const CONTENT_TYPES = ['species', 'articles', 'events', 'sites', 'layers'] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  species: 'Species',
  articles: 'Articles & announcements',
  events: 'Events',
  sites: 'Planting sites',
  layers: 'Map layers',
};
/** Staff roles that prepare (create and edit) each content type. Administrators always can. */
export const CONTENT_EDITORS: Record<ContentType, readonly Role[]> = {
  species: ['expert'],
  articles: ['expert'],
  events: ['monitor', 'expert'],
  sites: ['monitor'],
  layers: [],
};
export const canEditContent = (role: Role | null | undefined, type: ContentType): boolean =>
  hasRole(role, ...CONTENT_EDITORS[type]);
/** Only administrators decide what becomes public (publish / unpublish, and changes to published content). */
export const canPublish = (role: Role | null | undefined): boolean => role === 'admin';

// ── Content & layers ─────────────────────────────────────────────────────────
export const ARTICLE_CATEGORIES = ['announcement', 'news', 'guide', 'conservation', 'species', 'law'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];
export const ARTICLE_CATEGORY_LABELS: Record<ArticleCategory, string> = {
  announcement: 'Announcement',
  news: 'News',
  guide: 'Field guide',
  conservation: 'Conservation',
  species: 'Species spotlight',
  law: 'Laws & policies',
};

export const LAYER_CATEGORIES = ['boundary', 'protected_area', 'forest_cover', 'hydrology', 'other'] as const;
export type LayerCategory = (typeof LAYER_CATEGORIES)[number];
export const LAYER_CATEGORY_LABELS: Record<LayerCategory, string> = {
  boundary: 'Administrative boundary',
  protected_area: 'Protected area',
  forest_cover: 'Forest / land cover',
  hydrology: 'Rivers & watersheds',
  other: 'Other',
};
export const MAX_LAYER_FEATURES = 5000;
export const MAX_LAYER_UPLOAD_MB = 15;

// ── Analysis ─────────────────────────────────────────────────────────────────
export const HOTSPOT_CELLS = [0.05, 0.1, 0.25, 0.5] as const;
export const HOTSPOT_METRICS = ['trees', 'species', 'threatened_trees', 'threatened_species'] as const;
export type HotspotMetric = (typeof HOTSPOT_METRICS)[number];
export const HOTSPOT_METRIC_LABELS: Record<HotspotMetric, string> = {
  trees: 'Trees recorded',
  species: 'Species richness',
  threatened_trees: 'Threatened trees',
  threatened_species: 'Threatened species',
};

export const REPORT_TYPES = [
  'species_inventory',
  'threatened_species',
  'monitoring_summary',
  'survival',
  'incidents',
  'carbon',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_LABELS: Record<ReportType, string> = {
  species_inventory: 'Species inventory',
  threatened_species: 'Threatened species',
  monitoring_summary: 'Monitoring summary',
  survival: 'Planting survival',
  incidents: 'Incident reports',
  carbon: 'Carbon stock',
};
export const REPORT_DESCRIPTIONS: Record<ReportType, string> = {
  species_inventory: 'Every species recorded, with tree counts, verification and conservation status.',
  threatened_species: 'Threatened species (DENR / IUCN) with their recorded trees and mother trees.',
  monitoring_summary: 'Measurements taken in the period, health condition and threats observed.',
  survival: 'Seedlings planted per site and species with their latest survival rate.',
  incidents: 'Reported incidents with type, severity and resolution status.',
  carbon: 'Above-ground biomass, carbon and CO₂-equivalent stored by living trees.',
};

export const EXPORT_FORMATS = ['csv', 'geojson', 'kml', 'dwc'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: 'CSV (spreadsheet)',
  geojson: 'GeoJSON (GIS)',
  kml: 'KML (Google Earth)',
  dwc: 'Darwin Core CSV (GBIF)',
};
