import { Router } from 'express';
import { z } from 'zod';
import { MAX_LAYER_FEATURES, MAX_LAYER_UPLOAD_MB, type PublishStatus } from '../../../shared/constants.js';
import { contentStatusParam, idParam, layerMetaSchema, layerUpdateSchema } from '../../../shared/schemas.js';
import type { GeoJsonGeometry, LayerDTO, LayerFeatureCollection } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { audit } from '../services/audit.js';
import { dataFileUpload } from '../services/photos.js';
import { canView, statusFilter, statusHandler } from '../services/publishing.js';
import { Params } from '../services/tree-queries.js';
import { badRequest, currentUser, notFound, parseJsonField, requirePermission } from '../utils/http.js';

export const layersRouter = Router();

const LAYER_COLUMNS = `
  id, name, description, category, color, status, published_at AS "publishedAt", show_by_default AS "showByDefault",
  name_property AS "nameProperty", source, feature_count AS "featureCount", extent::text AS extent, created_at AS "createdAt"`;

/** box text "(x2,y2),(x1,y1)" → [minLng, minLat, maxLng, maxLat] */
function parseBox(text: string | null): [number, number, number, number] | null {
  if (!text) return null;
  const n = text.match(/-?[\d.eE+-]+/g)?.map(Number);
  if (!n || n.length !== 4) return null;
  return [Math.min(n[0]!, n[2]!), Math.min(n[1]!, n[3]!), Math.max(n[0]!, n[2]!), Math.max(n[1]!, n[3]!)];
}

const toDto = ({ extent, ...rest }: Omit<LayerDTO, 'bbox'> & { extent: string | null }): LayerDTO => ({ ...rest, bbox: parseBox(extent) });

/** Published layers for the map; administrators list drafts and unpublished layers with `?status=`. */
layersRouter.get('/', async (req, res) => {
  const { status } = z.object({ status: contentStatusParam }).parse(req.query);
  const p = new Params();
  const rows = await query<Omit<LayerDTO, 'bbox'> & { extent: string | null }>(
    `SELECT ${LAYER_COLUMNS} FROM map_layers WHERE ${statusFilter('status', 'layers', req.user, status, p)} ORDER BY category, name`,
    p.values,
  );
  res.json({ items: rows.map(toDto) });
});

layersRouter.get('/:id/features', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const layer = await maybeOne<{ status: PublishStatus }>('SELECT status FROM map_layers WHERE id = $1', [id]);
  if (!layer || !canView(layer.status, 'layers', req.user)) throw notFound('Map layer');
  const rows = await query<{ id: number; name: string | null; geometry: GeoJsonGeometry }>(
    'SELECT id, name, geometry FROM layer_features WHERE layer_id = $1 ORDER BY id',
    [id],
  );
  const fc: LayerFeatureCollection = {
    type: 'FeatureCollection',
    features: rows.map((r) => ({ type: 'Feature', id: r.id, properties: { name: r.name }, geometry: r.geometry })),
  };
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.json(fc);
});

// ── GeoJSON import ───────────────────────────────────────────────────────────
const position = z
  .array(z.number().finite())
  .min(2)
  .transform((p) => [Math.round(p[0]! * 1e6) / 1e6, Math.round(p[1]! * 1e6) / 1e6] as [number, number]);
const geometrySchema: z.ZodType<GeoJsonGeometry> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: position }),
  z.object({ type: z.literal('MultiPoint'), coordinates: z.array(position) }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(position).min(2) }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(z.array(position).min(2)) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(position).min(4)).min(1) }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(z.array(z.array(position).min(4)).min(1)) }),
]);

const featureSchema = z.object({
  type: z.literal('Feature'),
  geometry: geometrySchema.nullable(),
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
});

const NAME_KEYS = ['name', 'NAME', 'Name', 'NAME_2', 'NAME_1', 'ADM3_EN', 'ADM2_EN', 'ADM1_EN', 'adm3_en', 'adm2_en', 'barangay', 'municipality', 'province', 'title', 'label'];

function allPositions(g: GeoJsonGeometry): [number, number][] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'MultiPoint':
    case 'LineString':
      return g.coordinates;
    case 'MultiLineString':
    case 'Polygon':
      return g.coordinates.flat();
    case 'MultiPolygon':
      return g.coordinates.flat(2);
  }
}

function bboxOf(points: [number, number][]): [number, number, number, number] {
  let a = Infinity;
  let b = Infinity;
  let c = -Infinity;
  let d = -Infinity;
  for (const [x, y] of points) {
    a = Math.min(a, x);
    b = Math.min(b, y);
    c = Math.max(c, x);
    d = Math.max(d, y);
  }
  return [a, b, c, d];
}

const boxLiteral = (bb: [number, number, number, number]) => `(${bb[2]},${bb[3]}),(${bb[0]},${bb[1]})`;
const polygonLiteral = (ring: [number, number][]) => `(${ring.map(([x, y]) => `(${x},${y})`).join(',')})`;

function sanitizeProperties(props: Record<string, unknown> | null | undefined): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(props ?? {}).slice(0, 30)) {
    const key = k.slice(0, 60);
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'string') out[key] = v.slice(0, 200);
  }
  return out;
}

layersRouter.post('/', requirePermission('layers.edit'), uploadLimiter, dataFileUpload(MAX_LAYER_UPLOAD_MB), async (req, res) => {
  const user = currentUser(req);
  const meta = layerMetaSchema.parse(parseJsonField((req.body as { data?: unknown } | undefined)?.data));
  if (!req.file) throw badRequest('Choose a GeoJSON file to upload.');
  let json: unknown;
  try {
    json = JSON.parse(req.file.buffer.toString('utf8'));
  } catch {
    throw badRequest('The file is not valid JSON. Export your layer as GeoJSON (EPSG:4326).');
  }
  const root = z.object({ type: z.string() }).passthrough().safeParse(json);
  if (!root.success) throw badRequest('The file is not GeoJSON.');
  const rawFeatures: unknown[] =
    root.data.type === 'FeatureCollection'
      ? z.object({ features: z.array(z.unknown()) }).parse(json).features
      : root.data.type === 'Feature'
        ? [json]
        : [{ type: 'Feature', geometry: json, properties: {} }];
  if (rawFeatures.length === 0) throw badRequest('The GeoJSON contains no features.');
  if (rawFeatures.length > MAX_LAYER_FEATURES) throw badRequest(`Layers are limited to ${MAX_LAYER_FEATURES.toLocaleString()} features.`);

  const features: { name: string | null; properties: Record<string, unknown>; geometry: GeoJsonGeometry; bbox: [number, number, number, number] }[] = [];
  for (const [i, raw] of rawFeatures.entries()) {
    const parsed = featureSchema.safeParse(raw);
    if (!parsed.success) throw badRequest(`Feature ${i + 1} has an unsupported or invalid geometry.`);
    const { geometry, properties } = parsed.data;
    if (!geometry) continue;
    const points = allPositions(geometry);
    if (points.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 90)) {
      throw badRequest('Coordinates must be WGS84 longitude/latitude (EPSG:4326). Reproject the layer first, e.g. in QGIS.');
    }
    const props = sanitizeProperties(properties);
    const nameKey = meta.nameProperty ?? NAME_KEYS.find((k) => typeof props[k] === 'string' || typeof props[k] === 'number');
    const name = nameKey && props[nameKey] != null ? String(props[nameKey]).slice(0, 200) : null;
    features.push({ name, properties: props, geometry, bbox: bboxOf(points) });
  }
  if (features.length === 0) throw badRequest('None of the features has a geometry.');
  const corners: [number, number][] = features.flatMap((f): [number, number][] => [
    [f.bbox[0], f.bbox[1]],
    [f.bbox[2], f.bbox[3]],
  ]);
  const extent = bboxOf(corners);

  const layerId = await tx(async (client) => {
    const layer = await one<{ id: number }>(
      `INSERT INTO map_layers (name, description, category, color, show_by_default, name_property, source,
                               feature_count, extent, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::box, $10) RETURNING id`,
      [meta.name, meta.description, meta.category, meta.color, meta.showByDefault, meta.nameProperty, meta.source, features.length, boxLiteral(extent), user.id],
      client,
    );
    for (const f of features) {
      const row = await one<{ id: number }>(
        `INSERT INTO layer_features (layer_id, name, properties, geometry, bbox) VALUES ($1, $2, $3, $4, $5::box) RETURNING id`,
        [layer.id, f.name, JSON.stringify(f.properties), JSON.stringify(f.geometry), boxLiteral(f.bbox)],
        client,
      );
      const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const parts: number[] = [];
      const holes: boolean[] = [];
      const rings: string[] = [];
      const boxes: string[] = [];
      polygons.forEach((poly, part) =>
        poly.forEach((ring, ri) => {
          parts.push(part);
          holes.push(ri > 0);
          rings.push(polygonLiteral(ring));
          boxes.push(boxLiteral(bboxOf(ring)));
        }),
      );
      if (rings.length) {
        await query(
          `INSERT INTO layer_feature_rings (feature_id, part, is_hole, ring, bbox)
           SELECT $1, x.part, x.is_hole, x.ring::polygon, x.bbox::box
             FROM unnest($2::int[], $3::boolean[], $4::text[], $5::text[]) AS x(part, is_hole, ring, bbox)`,
          [row.id, parts, holes, rings, boxes],
          client,
        );
      }
    }
    await audit(client, req, {
      action: 'layer.create',
      entity: 'layer',
      entityId: layer.id,
      summary: `Imported layer "${meta.name}" with ${features.length} feature(s)`,
    });
    return layer.id;
  });
  const created = await one<Omit<LayerDTO, 'bbox'> & { extent: string | null }>(`SELECT ${LAYER_COLUMNS} FROM map_layers WHERE id = $1`, [layerId]);
  res.status(201).json({ layer: toDto(created) });
});

layersRouter.patch('/:id', requirePermission('layers.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = layerUpdateSchema.parse(req.body);
  const columns: Record<string, string> = {
    name: 'name',
    description: 'description',
    category: 'category',
    color: 'color',
    showByDefault: 'show_by_default',
    nameProperty: 'name_property',
    source: 'source',
  };
  const entries = Object.entries(input).filter(([k, v]) => v !== undefined && k in columns);
  if (entries.length === 0) throw badRequest('Nothing to update.');
  await tx(async (client) => {
    const values = entries.map(([, v]) => v);
    const sets = entries.map(([k], i) => `${columns[k]} = $${i + 2}`);
    const row = await maybeOne(`UPDATE map_layers SET ${sets.join(', ')} WHERE id = $1 RETURNING id`, [id, ...values], client);
    if (!row) throw notFound('Map layer');
    if (input.nameProperty !== undefined && input.nameProperty) {
      await query(`UPDATE layer_features SET name = left(properties ->> $2, 200) WHERE layer_id = $1`, [id, input.nameProperty], client);
    }
    await audit(client, req, { action: 'layer.update', entity: 'layer', entityId: id, summary: `Updated layer settings (${entries.map(([k]) => k).join(', ')})` });
  });
  const updated = await one<Omit<LayerDTO, 'bbox'> & { extent: string | null }>(`SELECT ${LAYER_COLUMNS} FROM map_layers WHERE id = $1`, [id]);
  res.json({ layer: toDto(updated) });
});

layersRouter.patch('/:id/status', requirePermission('content.publish'), statusHandler('layers'));

layersRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const row = await maybeOne<{ name: string }>('DELETE FROM map_layers WHERE id = $1 RETURNING name', [id], client);
    if (!row) throw notFound('Map layer');
    await audit(client, req, { action: 'layer.delete', entity: 'layer', entityId: id, summary: `Deleted layer "${row.name}"` });
  });
  res.status(204).end();
});
