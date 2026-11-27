import { rateLimit } from 'express-rate-limit';
import { config } from '../config/env.js';

const limitMessage = (message: string) => ({ error: { message, code: 'RATE_LIMITED' } });

const common = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // TRUST_PROXY=all is a deliberate choice for an API behind Vercel, which overwrites X-Forwarded-For with the
  // visitor's address; the library would otherwise warn about it on every start.
  validate: { trustProxy: config.trustProxy !== true },
} as const;

export const apiLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: config.isTest ? 10_000 : 600,
  message: limitMessage('Too many requests – please slow down and try again in a minute.'),
});

export const authLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: config.isTest ? 1_000 : 20,
  skipSuccessfulRequests: true,
  message: limitMessage('Too many sign-in attempts. Please wait 15 minutes and try again.'),
});

/**
 * Failed sign-ins per account, from whatever address they come – limits password guessing even when the attempts
 * are spread over many addresses (or arrive through a proxy).
 */
export const accountLoginLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: config.isTest ? 1_000 : 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    return `account:${typeof email === 'string' ? email.trim().toLowerCase() : ''}`;
  },
  message: limitMessage('Too many failed sign-ins for this account. Please wait 15 minutes and try again.'),
});

export const uploadLimiter = rateLimit({
  ...common,
  windowMs: 10 * 60_000,
  limit: config.isTest ? 1_000 : 120,
  message: limitMessage('Upload limit reached. Please try again in a few minutes.'),
});

export const externalLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: config.isTest ? 1_000 : 30,
  message: limitMessage('Too many lookups – please wait a moment.'),
});
