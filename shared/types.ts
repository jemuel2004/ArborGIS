/** API response contracts (JSON, camelCase). */
import type {
  ArticleCategory,
  ContentType,
  DenrStatus,
  HealthState,
  IdMethod,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  IucnStatus,
  KeyTrait,
  LayerCategory,
  LocationSource,
  PhenologyStage,
  PhotoPart,
  PublishStatus,
  Role,
  SiteProgram,
  SpeciesOrigin,
  SpeciesTrait,
  Threat,
  TreeOrigin,
  TreePublication,
  TreeStatus,
  VerificationStatus,
} from './constants.js';
import type { BiomassMethod, DiversityIndices } from './ecology.js';
import type { Ring } from './geo.js';

export interface ApiErrorBody {
  error: { message: string; code?: string; fields?: Record<string, string[]> };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Publishing state carried by every content item (species, articles, events, sites, layers). */
export interface Publishable {
  status: PublishStatus;
  publishedAt: string | null;
}

export interface UserRef {
  id: number;
  fullName: string;
}

export interface SessionUser {
  id: number;
  email: string;
  fullName: string;
  organization: string | null;
  role: Role;
  /** Profile photo (`/uploads/…`), or null to show initials. */
  avatarUrl: string | null;
  createdAt: string;
  /** Signed in with a temporary password from an administrator: a new password must be chosen before anything else. */
  mustChangePassword: boolean;
  /** An administrator added the account: the person still has to accept the privacy notice themselves. */
  needsConsent: boolean;
}

export interface AdminUser extends SessionUser {
  isActive: boolean;
  lastLoginAt: string | null;
  treeCount: number;
}

/** Accounts per role and status (Admin Panel → Users). */
export interface UserSummary {
  total: number;
  active: number;
  deactivated: number;
  byRole: Record<Role, number>;
}

export interface UserList extends Paginated<AdminUser> {
  summary: UserSummary;
}

export interface PhotoDTO {
  id: number;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  part: PhotoPart;
  caption: string | null;
  credit: string | null;
}

// ── Species ──────────────────────────────────────────────────────────────────
export interface FamilyDTO {
  id: number;
  name: string;
  speciesCount: number;
}

export interface SpeciesRef {
  id: number;
  commonName: string;
  scientificName: string;
  isThreatened: boolean;
}

export interface SpeciesSummary extends SpeciesRef, Publishable {
  authority: string | null;
  family: string;
  familyId: number;
  origin: SpeciesOrigin;
  iucnStatus: IucnStatus | null;
  denrStatus: DenrStatus | null;
  maskLocations: boolean;
  localNames: string[];
  coverPhoto: PhotoDTO | null;
  treeCount: number;
}

export interface LocalNameDTO {
  name: string;
  language: string;
}

export interface SpeciesDetail extends SpeciesSummary {
  description: string | null;
  identificationNotes: string | null;
  habitatNotes: string | null;
  uses: string | null;
  propagation: string | null;
  elevationMinM: number | null;
  elevationMaxM: number | null;
  maxHeightM: number | null;
  woodDensity: number | null;
  floweringMonths: number[];
  fruitingMonths: number[];
  dataSources: string | null;
  localNameList: LocalNameDTO[];
  traits: Partial<Record<SpeciesTrait, string[]>>;
  /** Reference photos attached to the species itself. */
  photos: PhotoDTO[];
  /** Recent photos from verified field records of this species. */
  fieldPhotos: PhotoDTO[];
  lookalikes: (SpeciesRef & { note: string | null; thumbUrl: string | null })[];
  stats: { trees: number; verified: number; motherTrees: number; sites: number };
  updatedAt: string;
}

export interface KeyCandidate {
  species: SpeciesSummary;
  /** Answered characters the species matches. */
  matched: number;
  /** Characters the user answered. */
  answered: number;
  /** Answered characters with no data for this species. */
  unknown: number;
  /** Answered characters that contradict the species. */
  conflicts: number;
  /** matched / answered (0–1). */
  score: number;
  matchedTraits: SpeciesTrait[];
  conflictTraits: SpeciesTrait[];
  /** Answered characters ArborGIS has no information about for this species. */
  unknownTraits: SpeciesTrait[];
  /** What the species has instead, for each answered character it contradicts. */
  conflictValues: Partial<Record<KeyTrait, string[]>>;
}

/** Answer of the identification key. */
export interface KeyResult {
  /** Species that fit every answer first, then possible matches (missing information), then near misses. */
  candidates: KeyCandidate[];
  totalSpecies: number;
  answered: number;
  /** Species known to fit every answer. */
  matching: number;
  /** Species that contradict no answer but lack information for some. */
  possible: number;
  /**
   * For every character and option: how many species are known to have it among those that fit the other answers –
   * how many would remain if that option were chosen. 0 means no remaining species has it.
   */
  optionCounts: Record<KeyTrait, Record<string, number>>;
}

export interface SpeciesOption {
  id: number;
  commonName: string;
  scientificName: string;
  isThreatened: boolean;
  origin: SpeciesOrigin;
  /** Thumbnail of the species' reference photo, to recognise it in pickers. */
  thumbUrl: string | null;
}

export interface PhotoIdSuggestion {
  scientificName: string;
  commonNames: string[];
  family: string | null;
  score: number;
  species: SpeciesSummary | null;
}

// ── Trees ────────────────────────────────────────────────────────────────────
/**
 * Compact map point: [id, lat, lng, kind, flags, speciesId].
 * kind: 0 = recorded species, 1 = threatened species, 2 = unidentified.
 * flags: 1 masked · 2 awaiting review · 4 not alive · 8 heritage · 16 mother tree.
 * speciesId: 0 when not identified; the map shows that species' photo as the marker.
 */
export type MapPoint = [number, number, number, 0 | 1 | 2, number, number];
export const POINT_FLAGS = { masked: 1, pending: 2, inactive: 4, heritage: 8, mother: 16, unpublished: 32 } as const;

export interface MapPointsResponse {
  points: MapPoint[];
  truncated: boolean;
  total: number;
}

export interface MeasurementBrief {
  observedOn: string;
  dbhCm: number | null;
  heightM: number | null;
  health: HealthState;
}

export interface TreeSummary {
  id: number;
  code: string;
  species: SpeciesRef | null;
  suggestedName: string | null;
  latitude: number;
  longitude: number;
  masked: boolean;
  status: TreeStatus;
  verification: VerificationStatus;
  /** An administrator can take a record off the public map; public = verified and published. */
  publication: TreePublication;
  /** On the Public Portal right now: verified, published, of a published species. */
  isPublic: boolean;
  origin: TreeOrigin;
  isHeritage: boolean;
  isMotherTree: boolean;
  site: { id: number; name: string } | null;
  latestMeasurement: MeasurementBrief | null;
  coverPhoto: PhotoDTO | null;
  /** The species' reference photo – shown (labelled as such) when the tree has no photo of its own. */
  speciesPhoto: PhotoDTO | null;
  recordedBy: UserRef | null;
  createdAt: string;
  daysSinceMeasured: number | null;
}

export interface MeasurementDTO {
  id: number;
  observedOn: string;
  dbhCm: number | null;
  heightM: number | null;
  crownWidthM: number | null;
  health: HealthState;
  phenology: PhenologyStage[];
  threats: Threat[];
  notes: string | null;
  assessmentLabel: string | null;
  recordedBy: UserRef | null;
  photos: PhotoDTO[];
  createdAt: string;
}

export interface CarbonEstimate {
  method: BiomassMethod;
  observedOn: string;
  dbhCm: number;
  heightM: number | null;
  woodDensity: number;
  woodDensityIsDefault: boolean;
  agbKg: number;
  carbonKg: number;
  co2eKg: number;
}

export interface TreeDetail extends TreeSummary {
  accuracyM: number | null;
  elevationM: number | null;
  locationSource: LocationSource;
  locality: string | null;
  plantedOn: string | null;
  notes: string | null;
  idMethod: IdMethod;
  verifiedBy: UserRef | null;
  verifiedAt: string | null;
  verificationNote: string | null;
  /** When an administrator unpublished the record, who did it and why (staff and the recorder see this). */
  unpublishedAt: string | null;
  unpublishedBy: UserRef | null;
  unpublishReason: string | null;
  speciesDetail: Pick<SpeciesSummary, 'origin' | 'iucnStatus' | 'denrStatus' | 'family'> | null;
  photos: PhotoDTO[];
  measurements: MeasurementDTO[];
  carbon: CarbonEstimate | null;
  adoption: { count: number; adoptedByMe: boolean; nickname: string | null };
  permissions: { canEdit: boolean; canDelete: boolean; canVerify: boolean; canPublish: boolean; canMeasure: boolean; canSeeExact: boolean };
  updatedAt: string;
}

export interface NearbyTree {
  id: number;
  code: string;
  species: SpeciesRef | null;
  distanceM: number;
  status: TreeStatus;
}

export interface ImportReport {
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  created: number;
  errors: { row: number; message: string }[];
}

// ── Planting sites ───────────────────────────────────────────────────────────
export interface SiteSummary extends Publishable {
  id: number;
  name: string;
  program: SiteProgram;
  managingOrg: string | null;
  establishedOn: string | null;
  centerLat: number;
  centerLng: number;
  areaHa: number | null;
  planted: number;
  alive: number | null;
  survivalRate: number | null;
  speciesCount: number;
  lastCheckedOn: string | null;
  monitoringIntervalDays: number;
  taggedTrees: number;
}

export interface SurvivalCheckDTO {
  id: number;
  checkedOn: string;
  aliveCount: number;
  notes: string | null;
  recordedBy: UserRef | null;
}

export interface BatchDTO {
  id: number;
  species: SpeciesRef;
  quantity: number;
  plantedOn: string;
  event: { id: number; title: string } | null;
  notes: string | null;
  checks: SurvivalCheckDTO[];
  latestAlive: number | null;
  survivalRate: number | null;
}

export interface SiteDetail extends SiteSummary {
  description: string | null;
  boundary: Ring | null;
  batches: BatchDTO[];
  diversity: DiversityIndices;
  survivalTrend: { checkedOn: string; rate: number }[];
  createdBy: UserRef | null;
  canManage: boolean;
}

// ── Incidents ────────────────────────────────────────────────────────────────
export interface IncidentSummary {
  id: number;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  description: string;
  latitude: number;
  longitude: number;
  occurredOn: string | null;
  tree: { id: number; code: string } | null;
  reporter: UserRef | null;
  assignedTo: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentUpdateDTO {
  id: number;
  status: IncidentStatus;
  note: string | null;
  author: UserRef | null;
  createdAt: string;
}

export interface IncidentDetail extends IncidentSummary {
  hideIdentity: boolean;
  photos: PhotoDTO[];
  updates: IncidentUpdateDTO[];
  resolvedAt: string | null;
  canManage: boolean;
}

// ── Events ───────────────────────────────────────────────────────────────────
export interface EventSummary extends Publishable {
  id: number;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  site: { id: number; name: string } | null;
  capacity: number | null;
  registered: number;
  isCancelled: boolean;
  /** Computed by the server clock. */
  hasEnded: boolean;
  organizer: UserRef | null;
  treesPlanted: number;
  myRegistration: { registeredAt: string; attended: boolean } | null;
}

export interface EventDetail extends EventSummary {
  canManage: boolean;
  participants: { user: UserRef & { email: string; organization: string | null }; registeredAt: string; attended: boolean }[] | null;
  batches: { id: number; species: SpeciesRef; quantity: number; site: { id: number; name: string } }[];
}

export interface CertificateDTO {
  participant: string;
  organization: string | null;
  event: { id: number; title: string; startsAt: string; endsAt: string; locationName: string };
  organizer: string | null;
  treesPlanted: number;
  certificateNo: string;
  issuedAt: string;
}

export interface AdoptionDTO {
  tree: TreeSummary;
  nickname: string | null;
  adoptedAt: string;
}

// ── Articles & layers ────────────────────────────────────────────────────────
/** The picture at the top of an article and on its news card. */
export interface ArticleCover {
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  alt: string | null;
  credit: string | null;
  sourceUrl: string | null;
}

export interface ArticleSummary extends Publishable {
  id: number;
  slug: string;
  title: string;
  summary: string;
  category: ArticleCategory;
  updatedAt: string;
  author: UserRef | null;
  readingMinutes: number;
  cover: ArticleCover | null;
}

export interface ArticleDetail extends ArticleSummary {
  body: string;
}

export interface LayerDTO extends Publishable {
  id: number;
  name: string;
  description: string | null;
  category: LayerCategory;
  color: string;
  showByDefault: boolean;
  nameProperty: string | null;
  source: string | null;
  featureCount: number;
  bbox: [number, number, number, number] | null;
  createdAt: string;
}

export interface LayerFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id: number;
    properties: { name: string | null };
    geometry: GeoJsonGeometry;
  }[];
}

export type GeoJsonGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'MultiPoint'; coordinates: [number, number][] }
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'MultiLineString'; coordinates: [number, number][][] }
  | { type: 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] };

// ── Notifications & audit ────────────────────────────────────────────────────
export interface NotificationDTO {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  actor: UserRef | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  meta: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

// ── Analysis & dashboard ─────────────────────────────────────────────────────
export interface AreaAnalysis {
  areaM2: number;
  trees: number;
  alive: number;
  threatenedTrees: number;
  diversity: DiversityIndices;
  carbon: { agbKg: number; carbonKg: number; co2eKg: number; treesMeasured: number };
  topSpecies: { species: SpeciesRef; count: number }[];
  unidentified: number;
  treeIds: number[];
}

export interface HotspotCell {
  /** South-west corner and size in degrees. */
  lat: number;
  lng: number;
  size: number;
  value: number;
  trees: number;
  species: number;
  threatenedTrees: number;
  threatenedSpecies: number;
}

export interface ChoroplethValue {
  featureId: number;
  name: string | null;
  value: number;
}

export interface Recommendation {
  species: SpeciesSummary;
  score: number;
  reasons: string[];
  nearbyRecords: number;
}

export interface RecommendationResponse {
  recommendations: Recommendation[];
  avoid: { species: SpeciesRef & { thumbUrl: string | null }; origin: SpeciesOrigin; nearbyRecords: number }[];
  area: { name: string | null; layer: string }[];
}

export interface DashboardStats {
  period: { from: string | null; to: string | null };
  totals: {
    trees: number;
    alive: number;
    species: number;
    threatenedSpecies: number;
    /** Staff statistics only (null on the public statistics). */
    verifiedShare: number | null;
    pendingReview: number | null;
    measurements: number;
    planted: number;
    survivalRate: number | null;
    co2eTonnes: number;
    openIncidents: number | null;
    contributors: number;
    recordedInPeriod: number;
  };
  monthly: { month: string; trees: number; measurements: number }[];
  topSpecies: { species: SpeciesRef; count: number }[];
  origin: { origin: SpeciesOrigin | 'unidentified'; count: number }[];
  conservation: { status: string; label: string; count: number }[];
  health: { health: HealthState; count: number }[];
  incidents: { type: IncidentType; count: number }[];
  diversity: DiversityIndices;
}

export interface MonitoringOverview {
  due: TreeSummary[];
  dueCount: number;
  overdueCount: number;
  recent: (MeasurementDTO & { tree: { id: number; code: string; species: SpeciesRef | null } })[];
  sitesNeedingCheck: SiteSummary[];
}

export interface ReportResult {
  type: string;
  title: string;
  generatedAt: string;
  period: { from: string | null; to: string | null };
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, string | number | null>[];
  summary: { label: string; value: string }[];
}

export interface PublicConfig {
  photoIdEnabled: boolean;
  version: string;
  /** Custom system logo uploaded by an administrator (`/uploads/…`), or null for the built-in logo. */
  logoUrl: string | null;
  /** Largest image the server accepts, in MB (larger photos are scaled down in the browser first). */
  maxUploadMb: number;
}

/** Work waiting for the signed-in staff member (Admin Dashboard). Sections the role cannot manage are null. */
export interface AdminSummary {
  /** The size of ArborGIS and the last 30 days of field work, for every staff role. */
  overview: { publicTrees: number; publishedSpecies: number; newRecordsLast30Days: number; measurementsLast30Days: number; measurementsTotal: number };
  review: { pending: number; rejectedLast30Days: number } | null;
  content: { type: ContentType; draft: number; unpublished: number; published: number }[];
  /** Species profiles missing a description, identification traits or a photo (species editors). */
  profiles: { incomplete: number; noDescription: number; noTraits: number; noPhoto: number } | null;
  incidents: { open: number; critical: number; submittedLast7Days: number } | null;
  monitoring: { due: number; overdue: number } | null;
  users: { total: number; active: number; newLast30Days: number; byRole: Record<Role, number> } | null;
  recentActivity: AuditEntry[] | null;
}

/** A signed-in person's own part in ArborGIS (Public Portal → My contributions). */
export interface MySummary {
  /** `verified`: verified and published (on the public map); `unpublished`: taken off the public map by an administrator. */
  records: { total: number; pending: number; verified: number; rejected: number; unpublished: number };
  adoptions: number;
  upcomingEvents: number;
  openReports: number;
}

/** System information for administrators (Admin Panel → Settings). */
export interface SystemStatus {
  version: string;
  environment: string;
  node: string;
  database: { ok: boolean; server: string | null; name: string; latencyMs: number | null };
  migrations: { version: string; applied: boolean; appliedAt: string | null }[];
  photoIdEnabled: boolean;
  maxUploadMb: number;
  allowedOrigins: string[];
  cookie: { secure: boolean; sameSite: 'lax' | 'strict' | 'none' };
}
