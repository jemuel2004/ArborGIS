import type { NextFunction, Request, Response } from 'express';
import { hasRole, type Role } from '../../../shared/constants.js';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, fields?: Record<string, string[]>) =>
  new HttpError(400, message, 'BAD_REQUEST', fields);
export const unauthorized = (message = 'Please sign in to continue') => new HttpError(401, message, 'UNAUTHENTICATED');
export const forbidden = (message = 'You do not have permission to do that') => new HttpError(403, message, 'FORBIDDEN');
export const notFound = (what = 'The requested item') => new HttpError(404, `${what} was not found`, 'NOT_FOUND');
export const conflict = (message: string) => new HttpError(409, message, 'CONFLICT');

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw unauthorized();
  next();
}

/** Allows the listed roles (administrators are always allowed). */
export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw unauthorized();
    if (!hasRole(req.user.role, ...roles)) throw forbidden();
    next();
  };

/** Returns the signed-in user or throws 401 (narrows the type inside handlers). */
export function currentUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}

/** Escapes LIKE/ILIKE wildcards in user input. */
export const likePattern = (value: string): string => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Parses a JSON string field from a multipart form. */
export function parseJsonField(value: unknown, field = 'data'): unknown {
  if (typeof value !== 'string' || value.length === 0) throw badRequest(`Missing "${field}" field`);
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw badRequest(`The "${field}" field is not valid JSON`);
  }
}

export const clientIp = (req: Request): string | null => req.ip ?? req.socket.remoteAddress ?? null;
