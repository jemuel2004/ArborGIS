import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import multer from 'multer';
import sharp, { type OutputInfo } from 'sharp';
import { z } from 'zod';
import { MAX_PHOTOS_PER_UPLOAD, type PhotoPart } from '../../../shared/constants.js';
import { config } from '../config/env.js';
import { query, type Db } from '../db/pool.js';
import { badRequest, parseJsonField } from '../utils/http.js';
import { deleteFiles, saveFile } from './storage.js';

const ACCEPTED_TYPES = /^image\/(jpeg|png|webp|gif|avif|heic|heif|tiff)$/;

/** Multipart parser for endpoints that accept photos (field "photos") plus a JSON "data" field. */
export const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: MAX_PHOTOS_PER_UPLOAD, fields: 10, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.test(file.mimetype)) {
      cb(badRequest('Only photos (JPEG, PNG or WebP) can be uploaded.'));
      return;
    }
    cb(null, true);
  },
}).array('photos', MAX_PHOTOS_PER_UPLOAD);

/** A single image (field "image") plus an optional square crop (field "crop", JSON) – profile photos and the logo. */
export const singleImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 2, fieldSize: 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.test(file.mimetype)) {
      cb(badRequest('Choose a JPEG, PNG or WebP image.'));
      return;
    }
    cb(null, true);
  },
}).single('image');

/**
 * A form with one optional picture (field "cover") and its JSON fields in "data" – articles. JSON requests without a
 * picture pass straight through.
 */
export const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 2, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.test(file.mimetype)) {
      cb(badRequest('Choose a JPEG, PNG or WebP picture for the cover.'));
      return;
    }
    cb(null, true);
  },
}).single('cover');

/** The JSON fields of a request: the "data" field of a multipart form, or the JSON body itself. */
export function formOrJson(req: Request): unknown {
  return req.is('multipart/form-data') ? parseJsonField((req.body as { data?: unknown } | undefined)?.data) : req.body;
}

/** Runs a rate limiter only for requests that carry files. */
export const forUploads =
  (limiter: RequestHandler): RequestHandler =>
  (req, res, next) =>
    req.is('multipart/form-data') ? limiter(req, res, next) : next();

/** A square region of an image, in pixels of the upright (EXIF-oriented) image – what the browser displayed. */
export const squareCropSchema = z.object({
  x: z.number().finite().min(0),
  y: z.number().finite().min(0),
  size: z.number().finite().positive(),
});
export type SquareCrop = z.infer<typeof squareCropSchema>;

/** The optional "crop" field of an image upload (JSON), or null for a centred square. */
export function cropFrom(body: unknown): SquareCrop | null {
  const raw = (body as { crop?: unknown } | undefined)?.crop;
  if (raw === undefined || raw === '') return null;
  return squareCropSchema.parse(parseJsonField(raw, 'crop'));
}

/**
 * Stores a square image (profile photo, logo) cut from the ORIGINAL upload: decodes it (rejecting anything that is
 * not a real image), applies EXIF orientation, extracts the chosen square (or the centre), resizes once with a
 * high-quality filter, strips metadata and saves a WebP that keeps transparency. Returns its file key.
 */
export async function storeSquareImage(buffer: Buffer, size = 640, crop?: SquareCrop | null): Promise<string> {
  const options = { failOn: 'error', limitInputPixels: 60_000_000 } as const;
  let data: Buffer;
  try {
    const meta = await sharp(buffer, options).metadata();
    const upright = (meta.orientation ?? 1) >= 5;
    const width = (upright ? meta.height : meta.width) ?? 0;
    const height = (upright ? meta.width : meta.height) ?? 0;
    if (!width || !height) throw new Error('no dimensions');
    // Keep the square inside the picture; without a crop, take the largest centred square.
    const side = Math.max(1, Math.min(Math.round(crop?.size ?? Math.min(width, height)), width, height));
    const left = Math.min(Math.max(0, Math.round(crop?.x ?? (width - side) / 2)), width - side);
    const top = Math.min(Math.max(0, Math.round(crop?.y ?? (height - side) / 2)), height - side);
    data = await sharp(buffer, options)
      .rotate()
      .extract({ left, top, width: side, height: side })
      .resize({ width: size, height: size, fit: 'fill', kernel: 'lanczos3', withoutEnlargement: true })
      .webp({ quality: 92, alphaQuality: 100, smartSubsample: true })
      .toBuffer();
  } catch {
    throw badRequest('The file is not a readable image. Please choose a JPEG, PNG or WebP image.');
  }
  const key = `${randomUUID()}.webp`;
  await saveFile(key, data);
  return key;
}

/** Deletes one stored file (ignores files that are already gone). */
export async function removeUpload(key: string | null | undefined): Promise<void> {
  await deleteFiles([key]);
}

/** Single data-file upload (CSV / GeoJSON) kept in memory, field name "file". */
export const dataFileUpload = (maxMb: number) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 5, fieldSize: 64 * 1024 },
  }).single('file');

export interface StoredImage {
  fileKey: string;
  thumbKey: string;
  width: number;
  height: number;
  bytes: number;
}

/** SQL fragment producing a PhotoDTO JSON object for photo alias `a`. */
export const PHOTO_JSON = (a = 'p') =>
  `json_build_object('id', ${a}.id, 'url', '/uploads/' || ${a}.file_key, 'thumbUrl', '/uploads/' || ${a}.thumb_key,
     'width', ${a}.width, 'height', ${a}.height, 'part', ${a}.part, 'caption', ${a}.caption, 'credit', ${a}.credit)`;

/** SQL for the thumbnail URL of a species' main reference photo (a whole-tree photo first), or NULL – species alias `a`. */
export const SPECIES_THUMB_SQL = (a = 's') =>
  `(SELECT '/uploads/' || ph.thumb_key FROM photos ph WHERE ph.species_id = ${a}.id ORDER BY (ph.part = 'whole') DESC, ph.id LIMIT 1)`;

/**
 * Decodes the upload (rejecting anything that is not a real image), applies EXIF orientation, strips all
 * metadata (including GPS – important for sensitive species) and stores a WebP image plus a thumbnail.
 */
export async function storeImage(buffer: Buffer): Promise<StoredImage> {
  let main: { data: Buffer; info: OutputInfo };
  let thumb: Buffer;
  try {
    const base = sharp(buffer, { failOn: 'error', limitInputPixels: 60_000_000 }).rotate();
    main = await base
      .clone()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    thumb = await base
      .clone()
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
  } catch {
    throw badRequest('One of the files is not a readable image. Please upload JPEG, PNG or WebP photos.');
  }
  const id = randomUUID();
  const image: StoredImage = {
    fileKey: `${id}.webp`,
    thumbKey: `${id}-thumb.webp`,
    width: main.info.width,
    height: main.info.height,
    bytes: main.info.size,
  };
  try {
    await saveFile(image.fileKey, main.data);
    await saveFile(image.thumbKey, thumb);
  } catch (err) {
    await deleteFiles([image.fileKey, image.thumbKey]); // no half-stored image
    throw err;
  }
  return image;
}

export async function removeStoredImages(images: { fileKey: string; thumbKey: string }[]): Promise<void> {
  await deleteFiles(images.flatMap((img) => [img.fileKey, img.thumbKey]));
}

/**
 * Stores uploaded files, runs `fn` (normally a DB transaction that inserts the photo rows) and deletes the
 * files again if `fn` fails, so no orphaned images are left behind.
 */
export async function withStoredImages<T>(
  files: Express.Multer.File[] | undefined,
  fn: (images: StoredImage[]) => Promise<T>,
): Promise<T> {
  const images: StoredImage[] = [];
  try {
    for (const file of files ?? []) images.push(await storeImage(file.buffer));
    return await fn(images);
  } catch (err) {
    await removeStoredImages(images);
    throw err;
  }
}

export interface PhotoOwner {
  treeId?: number | null;
  measurementId?: number | null;
  speciesId?: number | null;
  incidentId?: number | null;
}

export async function insertPhotos(
  db: Db,
  images: StoredImage[],
  owner: PhotoOwner,
  parts: PhotoPart[],
  uploadedBy: number,
  meta: { caption?: string | null; credit?: string | null } = {},
): Promise<number[]> {
  const ids: number[] = [];
  for (const [i, img] of images.entries()) {
    const row = await query<{ id: number }>(
      `INSERT INTO photos (file_key, thumb_key, width, height, bytes, part, caption, credit,
                           tree_id, measurement_id, species_id, incident_id, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [
        img.fileKey,
        img.thumbKey,
        img.width,
        img.height,
        img.bytes,
        parts[i] ?? 'whole',
        meta.caption ?? null,
        meta.credit ?? null,
        owner.treeId ?? null,
        owner.measurementId ?? null,
        owner.speciesId ?? null,
        owner.incidentId ?? null,
        uploadedBy,
      ],
      db,
    );
    ids.push(row[0]!.id);
  }
  return ids;
}

/** Image keys of photos attached to a record – read them before deleting the record, remove files after commit. */
export async function photoKeysFor(db: Db, where: string, params: unknown[]): Promise<{ fileKey: string; thumbKey: string }[]> {
  return query<{ fileKey: string; thumbKey: string }>(
    `SELECT file_key AS "fileKey", thumb_key AS "thumbKey" FROM photos WHERE ${where}`,
    params,
    db,
  );
}
