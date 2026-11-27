import { rateLimit } from 'express-rate-limit';
import { config } from '../config/env.js';

const limitMessage = (message: string) => ({ error: { message, code: 'RATE_LIMITED' } });

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: config.isTest ? 10_000 : 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: limitMessage('Too many requests – please slow down and try again in a minute.'),
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.isTest ? 1_000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: limitMessage('Too many sign-in attempts. Please wait 15 minutes and try again.'),
});

export const uploadLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: config.isTest ? 1_000 : 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: limitMessage('Upload limit reached. Please try again in a few minutes.'),
});

export const externalLimiter = rateLimit({
  windowMs: 60_000,
  limit: config.isTest ? 1_000 : 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: limitMessage('Too many lookups – please wait a moment.'),
});
