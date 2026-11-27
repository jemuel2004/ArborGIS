import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { config } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import { apiLimiter } from './middleware/rate-limit.js';
import { accountSetupGate, cors, originCheck, requestId } from './middleware/security.js';
import { apiRouter } from './routes/index.js';
import { loadSession } from './services/session.js';
import { uploadsHandler } from './services/storage.js';

/**
 * The ArborGIS API: JSON under /api and uploaded photos under /uploads – nothing else.
 * The web app (frontend/) is built and hosted separately and calls this API from the origins in CORS_ORIGINS.
 */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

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
      strictTransportSecurity: config.trustProxy !== false ? undefined : false,
    }),
  );
  app.use(compression());

  // Uploaded photos (from the uploads folder or the database – UPLOAD_STORAGE): random file names, cached forever.
  app.use('/uploads', uploadsHandler());

  app.use('/api', apiLimiter, express.json({ limit: '1mb' }), originCheck, loadSession, accountSetupGate, apiRouter);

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
