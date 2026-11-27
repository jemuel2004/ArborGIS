import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { config } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import { apiLimiter } from './middleware/rate-limit.js';
import { cors, originCheck, requestId } from './middleware/security.js';
import { apiRouter } from './routes/index.js';
import { loadSession } from './services/session.js';

/**
 * The ArborGIS API: JSON under /api and uploaded photos under /uploads – nothing else.
 * The web app (frontend/) is built and hosted separately and calls this API from the origins in CORS_ORIGINS.
 */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);

  app.use(requestId);
  app.use(cors);
  app.use(
    helmet({
      // API responses are data, never pages: they may not load anything or be framed.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
      },
      crossOriginEmbedderPolicy: false,
      strictTransportSecurity: config.trustProxy ? undefined : false,
    }),
  );
  app.use(compression());

  // Uploaded photos: random file names, so they can be cached forever. The frontend may show them from another origin.
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      index: false,
      fallthrough: false,
      immutable: true,
      maxAge: '365d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      },
    }),
  );

  app.use('/api', apiLimiter, express.json({ limit: '1mb' }), originCheck, loadSession, apiRouter);

  // A short description at the root helps when the API runs on its own domain (and suits platform health checks).
  app.get('/', (_req, res) => {
    res.json({ name: 'ArborGIS API', version: config.version, health: '/api/health' });
  });
  app.use((_req, res) => {
    res.status(404).json({ error: { message: 'Not found.', code: 'NOT_FOUND' } });
  });

  app.use(errorHandler);
  return app;
}
