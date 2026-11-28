/**
 * Validation schemas shared by the API (authoritative validation) and the web forms
 * (instant feedback). Server handlers always re-validate – the client is never trusted.
 */
import { z } from 'zod';
import {
  ARTICLE_CATEGORIES,
  DENR_STATUSES,
  EXPORT_FORMATS,
  HABITATS,
  HEALTH_STATES,
  HOTSPOT_CELLS,
  HOTSPOT_METRICS,
  ID_METHODS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  INCIDENT_TYPES,
  IUCN_STATUSES,
  KEY_TRAIT_IDS,
  LAYER_CATEGORIES,
  LOCATION_SOURCES,
  MAX_PHOTOS_PER_UPLOAD,
  PH_BOUNDS,
  PHENOLOGY_STAGES,
  PHOTO_PARTS,
  PUBLISH_STATUSES,
  RAPID_CONDITIONS,
  REPORT_TYPES,
  ROLES,
  SITE_PROGRAMS,
  SPECIES_ORIGINS,
  SPECIES_TRAITS,
  THREATS,
  TREE_ORIGINS,
  TREE_PUBLICATIONS,
  TREE_STATUSES,
  VERIFICATION_STATUSES,
  traitOptions,
} from './constants.js';

// ── Building blocks ──────────────────────────────────────────────────────────
export const requiredText = (label: string, min: number, max: number) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, min <= 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

/** Optional free text: trims, and turns empty strings into `null`. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const isWebLink = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch {
    return false;
  }
};

/** Optional web address (http or https only, so no `javascript:` links); empty becomes `null`. */
export const optionalWebLink = z
  .string()
  .trim()
  .max(500, 'Keep the link under 500 characters')
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isWebLink(v), 'Use a full web address, e.g. https://commons.wikimedia.org/…');

export const id = z.number({ error: 'Required' }).int().positive();
export const idParam = z.coerce.number().int().positive();

const todayPlusOne = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
export const isoDate = z.iso.date({ error: 'Use a valid date (YYYY-MM-DD)' });
export const pastDate = isoDate.refine((v) => v <= todayPlusOne(), 'Date cannot be in the future');
/** Date of a tree measurement – mirrors the `tree_measurements_date_check` constraint. */
export const observationDate = pastDate.refine((v) => v >= '1900-01-01', 'Use a date from 1900 onwards');

export const latitude = z
  .number({ error: 'Latitude is required' })
  .min(PH_BOUNDS.minLat, 'Location must be inside the Philippines')
  .max(PH_BOUNDS.maxLat, 'Location must be inside the Philippines');
export const longitude = z
  .number({ error: 'Longitude is required' })
  .min(PH_BOUNDS.minLng, 'Location must be inside the Philippines')
  .max(PH_BOUNDS.maxLng, 'Location must be inside the Philippines');

/** [lng, lat] pair, GeoJSON axis order. */
export const lngLat = z.tuple([longitude, latitude]);
export const polygonRing = z
  .array(lngLat)
  .min(4, 'A polygon needs at least three corners')
  .max(5000, 'Polygon is too detailed')
  .refine((ring) => {
    const a = ring[0];
    const b = ring[ring.length - 1];
    return !!a && !!b && a[0] === b[0] && a[1] === b[1];
  }, 'Polygon must be closed');

/** Treats empty query-string values as "not provided". */
export const qp = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' || v === 'null' || v === 'undefined' ? undefined : v), schema);
const qBool = qp(z.enum(['true', 'false']).transform((v) => v === 'true').optional());
const qId = qp(z.coerce.number().int().positive().optional());
const qDate = qp(isoDate.optional());
export const pagination = {
  page: qp(z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: qp(z.coerce.number().int().min(1).max(100).default(25)),
};

// ── Publishing ───────────────────────────────────────────────────────────────
/** Body of PATCH /api/<content>/:id/status (administrators only). */
export const publishStatusSchema = z.object({ status: z.enum(PUBLISH_STATUSES, { error: 'Choose draft, published or unpublished' }) });
export type PublishStatusInput = z.input<typeof publishStatusSchema>;
/**
 * `?status=` on content lists. Leaving it out always means "published only" – that is what the Public Portal
 * shows. Draft, unpublished and `all` are reserved for staff who manage that content type.
 */
export const contentStatusParam = qp(z.enum([...PUBLISH_STATUSES, 'all']).optional());

// ── Auth & users ─────────────────────────────────────────────────────────────
const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  '1234567890',
  '12345678910',
  'qwertyuiop',
  'qwerty12345',
  '1q2w3e4r5t',
  'iloveyou123',
  'admin12345',
  'administrator',
  'arborgis123',
  'arborgis2024',
  'arborgis2025',
  'arborgis2026',
  'letmein1234',
  'welcome123',
  'changeme123',
]);

export const emailSchema = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'This password is too common – choose another')
  .refine((p) => new Set(p).size >= 4, 'Use a less repetitive password');

export const registerSchema = z
  .object({
    fullName: requiredText('Full name', 2, 120),
    email: emailSchema,
    password: passwordSchema,
    organization: optionalText(160),
    consent: z.literal(true, { error: 'Please accept the privacy notice to continue' }),
  })
  .superRefine((v, ctx) => {
    const local = v.email.split('@')[0] ?? '';
    if (local.length >= 4 && v.password.toLowerCase().includes(local)) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: 'Password must not contain your email name' });
    }
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(128),
});
export type LoginInput = z.input<typeof loginSchema>;

export const profileSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  organization: optionalText(160),
  /** The sign-in email. Changing it asks for the current password. */
  email: emailSchema.optional(),
  currentPassword: z.string().max(128).optional(),
});
export type ProfileInput = z.input<typeof profileSchema>;

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: passwordSchema,
    /** Required at the first sign-in of an account an administrator added: the person's own privacy consent. */
    consent: z.boolean().optional(),
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password different from the current one',
  });
export type PasswordChangeInput = z.input<typeof passwordChangeSchema>;

export const deleteAccountSchema = z.object({ password: z.string().min(1, 'Enter your password').max(128) });

/** An administrator's edit of someone's account: any of these, alone or together. */
export const userUpdateSchema = z
  .object({
    fullName: requiredText('Full name', 2, 120).optional(),
    email: emailSchema.optional(),
    organization: optionalText(160).optional(),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
/** The "Edit details" form in Admin Panel → Users & roles. */
export const userDetailsSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  email: emailSchema,
  organization: optionalText(160),
});
/** An administrator sets a password they choose for someone; by default the person must replace it at sign-in. */
export const userPasswordSchema = z.object({
  password: passwordSchema,
  mustChange: z.boolean().default(true),
});
/** An administrator adds an account (usually a staff member); it gets a temporary password. */
export const userCreateSchema = z.object({
  fullName: requiredText('Full name', 2, 120),
  email: emailSchema,
  organization: optionalText(160),
  role: z.enum(ROLES, { error: 'Choose a role' }),
});
export type UserCreateInput = z.infer<typeof userCreateSchema>;
export const userListQuerySchema = z.object({
  q: qp(z.string().trim().max(120).optional()),
  role: qp(z.enum(ROLES).optional()),
  active: qBool,
  ...pagination,
});

// ── Species ──────────────────────────────────────────────────────────────────
const months = z
  .array(z.number().int().min(1).max(12))
  .max(12)
  .default([])
  .transform((m) => [...new Set(m)].sort((a, b) => a - b));

export const speciesInputSchema = z
  .object({
    scientificName: requiredText('Scientific name', 3, 120).regex(
      /^[A-Z][a-z]+(?: [a-z][a-z-]+)(?: (?:subsp\.|var\.|f\.) [a-z][a-z-]+)?$/,
      'Use the binomial form, e.g. "Pterocarpus indicus"',
    ),
    authority: optionalText(120),
    commonName: requiredText('Common name', 2, 80),
    familyName: requiredText('Family', 3, 60).regex(/^[A-Z][a-z]+$/, 'One capitalised word, e.g. "Fabaceae"'),
    origin: z.enum(SPECIES_ORIGINS, { error: 'Choose an origin' }),
    iucnStatus: z.enum(IUCN_STATUSES).nullish().transform((v) => v ?? null),
    denrStatus: z.enum(DENR_STATUSES).nullish().transform((v) => v ?? null),
    maskLocations: z.boolean().default(false),
    description: optionalText(5000),
    identificationNotes: optionalText(3000),
    habitatNotes: optionalText(3000),
    uses: optionalText(3000),
    propagation: optionalText(3000),
    elevationMinM: z.number().int().min(0).max(3200).nullish().transform((v) => v ?? null),
    elevationMaxM: z.number().int().min(0).max(3200).nullish().transform((v) => v ?? null),
    maxHeightM: z.number().positive().max(100).nullish().transform((v) => v ?? null),
    woodDensity: z.number().min(0.1).max(1.5).nullish().transform((v) => v ?? null),
    floweringMonths: months,
    fruitingMonths: months,
    dataSources: optionalText(1500),
    localNames: z
      .array(z.object({ name: requiredText('Local name', 2, 80), language: requiredText('Language', 2, 40) }))
      .max(30)
      .default([]),
    traits: z.partialRecord(z.enum(SPECIES_TRAITS), z.array(z.string().max(40)).max(12)).default({}),
    lookalikeIds: z.array(id).max(10).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.elevationMinM != null && v.elevationMaxM != null && v.elevationMinM > v.elevationMaxM) {
      ctx.addIssue({ code: 'custom', path: ['elevationMaxM'], message: 'Must be at least the minimum elevation' });
    }
    for (const [trait, values] of Object.entries(v.traits) as [(typeof SPECIES_TRAITS)[number], string[]][]) {
      const allowed = traitOptions(trait);
      for (const value of values ?? []) {
        if (!(value in allowed)) {
          ctx.addIssue({ code: 'custom', path: ['traits', trait], message: `Unknown value "${value}"` });
        }
      }
    }
  });
export type SpeciesInput = z.input<typeof speciesInputSchema>;
export type SpeciesData = z.output<typeof speciesInputSchema>;

export const speciesListQuerySchema = z.object({
  q: qp(z.string().trim().max(80).optional()),
  familyId: qId,
  origin: qp(z.enum(SPECIES_ORIGINS).optional()),
  threatened: qBool,
  iucn: qp(z.enum(IUCN_STATUSES).optional()),
  denr: qp(z.enum(DENR_STATUSES).optional()),
  habitat: qp(z.enum(HABITATS).optional()),
  /** Species editors only: profiles missing a description, identification traits or a photo. */
  incomplete: qBool,
  status: contentStatusParam,
  sort: qp(z.enum(['name', 'scientific', 'records', 'recent']).default('name')),
  ...pagination,
});
export type SpeciesListQuery = z.input<typeof speciesListQuerySchema>;

export const identifyKeySchema = z.object({
  answers: z.partialRecord(z.enum(KEY_TRAIT_IDS), z.array(z.string().max(40)).max(10)).default({}),
});
export type IdentifyKeyInput = z.input<typeof identifyKeySchema>;

export const photoMetaSchema = z.object({
  parts: z.array(z.enum(PHOTO_PARTS)).max(MAX_PHOTOS_PER_UPLOAD).default([]),
  caption: optionalText(200),
  credit: optionalText(120),
});

// ── Trees & measurements ─────────────────────────────────────────────────────
const optNum = (min: number, max: number, label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .min(min, `${label} must be at least ${min}`)
    .max(max, `${label} must be at most ${max}`)
    .nullish()
    .transform((v) => v ?? null);

export const measurementInputSchema = z.object({
  observedOn: observationDate,
  dbhCm: optNum(0.1, 1500, 'DBH'),
  heightM: optNum(0.1, 100, 'Height'),
  crownWidthM: optNum(0.1, 80, 'Crown width'),
  health: z.enum(HEALTH_STATES, { error: 'Choose the tree condition' }),
  phenology: z.array(z.enum(PHENOLOGY_STAGES)).max(4).default([]),
  threats: z.array(z.enum(THREATS)).max(THREATS.length).default([]),
  notes: optionalText(2000),
  photoParts: z.array(z.enum(PHOTO_PARTS)).max(MAX_PHOTOS_PER_UPLOAD).default([]),
  clientId: z.uuid().optional(),
});
export type MeasurementInput = z.input<typeof measurementInputSchema>;

const treeFields = {
  speciesId: id.nullish().transform((v) => v ?? null),
  suggestedName: optionalText(120),
  latitude,
  longitude,
  accuracyM: optNum(0, 10_000, 'Accuracy'),
  elevationM: optNum(-50, 3200, 'Elevation'),
  locationSource: z.enum(LOCATION_SOURCES).default('map'),
  locality: optionalText(200),
  origin: z.enum(TREE_ORIGINS).default('unknown'),
  plantedOn: pastDate.nullish().transform((v) => v ?? null),
  siteId: id.nullish().transform((v) => v ?? null),
  isHeritage: z.boolean().default(false),
  isMotherTree: z.boolean().default(false),
  notes: optionalText(2000),
};

export const treeCreateSchema = z.object({
  ...treeFields,
  idMethod: z.enum(ID_METHODS).default('manual'),
  measurement: measurementInputSchema.omit({ photoParts: true, clientId: true }).nullish(),
  photoParts: z.array(z.enum(PHOTO_PARTS)).max(MAX_PHOTOS_PER_UPLOAD).default([]),
  clientId: z.uuid().optional(),
});
export type TreeCreateInput = z.input<typeof treeCreateSchema>;

export const treeUpdateSchema = z
  .object({ ...treeFields, status: z.enum(TREE_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type TreeUpdateInput = z.input<typeof treeUpdateSchema>;

export const treeFilterSchema = z.object({
  q: qp(z.string().trim().max(80).optional()),
  speciesId: qId,
  familyId: qId,
  siteId: qId,
  status: qp(z.enum([...TREE_STATUSES, 'active']).optional()),
  verification: qp(z.enum(VERIFICATION_STATUSES).optional()),
  /** Published or unpublished records only (staff, `scope=manage`; the public only ever sees published ones). */
  publication: qp(z.enum(TREE_PUBLICATIONS).optional()),
  origin: qp(z.enum(TREE_ORIGINS).optional()),
  speciesOrigin: qp(z.enum(SPECIES_ORIGINS).optional()),
  threatened: qBool,
  heritage: qBool,
  mother: qBool,
  health: qp(z.enum(HEALTH_STATES).optional()),
  from: qDate,
  to: qDate,
  mine: qBool,
  adopted: qBool,
  /** Only these records (comma-separated ids, at most 100) – e.g. the trees in a group on the map. */
  ids: qp(
    z
      .string()
      .regex(/^\d{1,9}(?:,\d{1,9}){0,99}$/, 'List up to 100 record ids, separated by commas')
      .transform((v) => [...new Set(v.split(',').map(Number))])
      .optional(),
  ),
  /**
   * `public` (default): verified records of published species, plus the viewer's own records – what the
   * Public Portal shows. `manage`: every record for staff in the Admin Panel (rejected ones only on request).
   */
  scope: qp(z.enum(['public', 'manage']).default('public')),
});
export type TreeFilters = z.output<typeof treeFilterSchema>;
export type TreeFilterInput = z.input<typeof treeFilterSchema>;

export const treeListQuerySchema = treeFilterSchema.extend({
  sort: qp(z.enum(['recent', 'oldest', 'code', 'species', 'due']).default('recent')),
  ...pagination,
});

export const verifySchema = z
  .object({
    decision: z.enum(['verified', 'rejected']),
    speciesId: id.nullish().transform((v) => v ?? null),
    note: optionalText(500),
  })
  .refine((v) => v.decision !== 'rejected' || !!v.note, {
    path: ['note'],
    message: 'Tell the recorder why the record was rejected',
  });
export type VerifyInput = z.input<typeof verifySchema>;

/** An administrator publishes a tree record on the public map, or takes it off with a reason. */
export const treePublicationSchema = z.object({
  publication: z.enum(TREE_PUBLICATIONS),
  /** Why the record is unpublished – shown to staff and to the person who recorded it (ignored when publishing). */
  reason: optionalText(300),
});
export type TreePublicationInput = z.input<typeof treePublicationSchema>;

export const rapidAssessmentSchema = z.object({
  condition: z.enum(RAPID_CONDITIONS),
  label: requiredText('Assessment label', 2, 80),
  observedOn: observationDate,
  notes: optionalText(500),
});
export type RapidAssessmentInput = z.input<typeof rapidAssessmentSchema>;

export const adoptSchema = z.object({ nickname: optionalText(60) });

export const nearbyQuerySchema = z.object({
  lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
  lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
  radius: qp(z.coerce.number().min(1).max(5000).default(25)),
  speciesId: qId,
});

export const importOptionsSchema = z.object({
  dryRun: z.boolean().default(true),
  markVerified: z.boolean().default(false),
});

// ── Planting sites ───────────────────────────────────────────────────────────
export const siteInputSchema = z
  .object({
    name: requiredText('Site name', 3, 120),
    description: optionalText(2000),
    program: z.enum(SITE_PROGRAMS),
    managingOrg: optionalText(160),
    establishedOn: pastDate.nullish().transform((v) => v ?? null),
    boundary: polygonRing.nullish().transform((v) => v ?? null),
    centerLat: latitude.nullish().transform((v) => v ?? null),
    centerLng: longitude.nullish().transform((v) => v ?? null),
    monitoringIntervalDays: z.number().int().min(7).max(730).default(90),
  })
  .refine((v) => !!v.boundary || (v.centerLat != null && v.centerLng != null), {
    path: ['boundary'],
    message: 'Draw the site boundary or pick its location on the map',
  });
export type SiteInput = z.input<typeof siteInputSchema>;

export const batchInputSchema = z.object({
  speciesId: id,
  quantity: z.number({ error: 'Enter how many were planted' }).int().min(1).max(1_000_000),
  plantedOn: pastDate,
  eventId: id.nullish().transform((v) => v ?? null),
  notes: optionalText(500),
});
export type BatchInput = z.input<typeof batchInputSchema>;

export const survivalCheckSchema = z.object({
  checkedOn: pastDate,
  aliveCount: z.number({ error: 'Enter the number of surviving seedlings' }).int().min(0).max(1_000_000),
  notes: optionalText(500),
});
export type SurvivalCheckInput = z.input<typeof survivalCheckSchema>;

// ── Incidents ────────────────────────────────────────────────────────────────
export const incidentCreateSchema = z.object({
  type: z.enum(INCIDENT_TYPES, { error: 'Choose the type of incident' }),
  severity: z.enum(INCIDENT_SEVERITIES).default('medium'),
  description: requiredText('Description', 10, 4000),
  latitude,
  longitude,
  occurredOn: pastDate.nullish().transform((v) => v ?? null),
  treeCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^ARB-\d{6}$/, 'Tree codes look like ARB-000123')
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  hideIdentity: z.boolean().default(false),
  photoParts: z.array(z.enum(PHOTO_PARTS)).max(MAX_PHOTOS_PER_UPLOAD).default([]),
  clientId: z.uuid().optional(),
});
export type IncidentCreateInput = z.input<typeof incidentCreateSchema>;

export const incidentUpdateSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  note: optionalText(1000),
  assignedTo: id.nullish().transform((v) => v ?? null),
});
export type IncidentUpdateInput = z.input<typeof incidentUpdateSchema>;

export const incidentListQuerySchema = z.object({
  status: qp(z.enum([...INCIDENT_STATUSES, 'open']).optional()),
  type: qp(z.enum(INCIDENT_TYPES).optional()),
  severity: qp(z.enum(INCIDENT_SEVERITIES).optional()),
  mine: qBool,
  assignedToMe: qBool,
  ...pagination,
});

// ── Events & adoption ────────────────────────────────────────────────────────
export const eventInputSchema = z
  .object({
    title: requiredText('Title', 3, 140),
    description: optionalText(4000),
    startsAt: z.iso.datetime({ offset: true, error: 'Choose a start date and time' }),
    endsAt: z.iso.datetime({ offset: true, error: 'Choose an end date and time' }),
    locationName: requiredText('Location', 3, 200),
    latitude: latitude.nullish().transform((v) => v ?? null),
    longitude: longitude.nullish().transform((v) => v ?? null),
    siteId: id.nullish().transform((v) => v ?? null),
    capacity: z.number().int().min(1).max(100_000).nullish().transform((v) => v ?? null),
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), { path: ['endsAt'], message: 'Must end after it starts' })
  .refine((v) => (v.latitude == null) === (v.longitude == null), {
    path: ['latitude'],
    message: 'Pick the location on the map',
  });
export type EventInput = z.input<typeof eventInputSchema>;

export const attendanceSchema = z.object({ attended: z.boolean() });

// ── Articles & layers ────────────────────────────────────────────────────────
export const articleInputSchema = z.object({
  title: requiredText('Title', 5, 160),
  summary: requiredText('Summary', 10, 400),
  body: requiredText('Body', 20, 60_000),
  category: z.enum(ARTICLE_CATEGORIES),
  // The cover picture itself travels with the article as the multipart file "cover"; these describe it.
  /** What the picture shows, for people who cannot see it. */
  coverAlt: optionalText(250),
  /** Who made the picture and under which licence. */
  coverCredit: optionalText(250),
  /** The page the picture came from, linked from the credit. */
  coverSourceUrl: optionalWebLink,
  /** Removes the current cover picture (ignored when a new one is uploaded). */
  removeCover: z.boolean().optional(),
});
export type ArticleInput = z.input<typeof articleInputSchema>;

export const layerMetaSchema = z.object({
  name: requiredText('Layer name', 3, 120),
  description: optionalText(1000),
  category: z.enum(LAYER_CATEGORIES),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #2a78d6')
    .transform((v) => v.toLowerCase()),
  showByDefault: z.boolean().default(false),
  nameProperty: optionalText(60),
  source: optionalText(300),
});
export type LayerMetaInput = z.input<typeof layerMetaSchema>;
export const layerUpdateSchema = layerMetaSchema.partial();

// ── Analysis, reports & exports ──────────────────────────────────────────────
export const areaAnalysisSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('polygon'), ring: polygonRing }),
  z.object({ kind: z.literal('circle'), center: lngLat, radiusM: z.number().min(10).max(50_000) }),
]);
export type AreaAnalysisInput = z.input<typeof areaAnalysisSchema>;

export const hotspotQuerySchema = z.object({
  cell: qp(
    z.coerce
      .number()
      .refine((v) => (HOTSPOT_CELLS as readonly number[]).includes(v), 'Unsupported cell size')
      .default(0.1),
  ),
  metric: qp(z.enum(HOTSPOT_METRICS).default('threatened_species')),
});

export const choroplethQuerySchema = z.object({
  layerId: idParam,
  metric: qp(z.enum(['trees', 'species', 'threatened_trees']).default('trees')),
});

export const recommendQuerySchema = z.object({
  lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
  lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
  habitat: qp(z.enum(HABITATS).optional()),
  elevationM: qp(z.coerce.number().min(0).max(3200).optional()),
  radiusKm: qp(z.coerce.number().min(1).max(100).default(25)),
});
export type RecommendQuery = z.input<typeof recommendQuerySchema>;

export const statsQuerySchema = z.object({ from: qDate, to: qDate });

export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES),
  from: qDate,
  to: qDate,
  siteId: qId,
  format: qp(z.enum(['json', 'csv']).default('json')),
});

export const exportQuerySchema = treeFilterSchema.extend({ format: z.enum(EXPORT_FORMATS) });

export const auditQuerySchema = z.object({
  entity: qp(z.string().trim().max(40).optional()),
  action: qp(z.string().trim().max(60).optional()),
  actorId: qId,
  ...pagination,
});

export const geocodeQuerySchema = z.object({ q: z.string().trim().min(2).max(120) });
export const elevationQuerySchema = z.object({
  lat: z.coerce.number().min(PH_BOUNDS.minLat).max(PH_BOUNDS.maxLat),
  lng: z.coerce.number().min(PH_BOUNDS.minLng).max(PH_BOUNDS.maxLng),
});
