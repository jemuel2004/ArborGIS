import { Router } from 'express';
import { notFound } from '../utils/http.js';
import { analysisRouter } from './analysis.js';
import { articlesRouter } from './articles.js';
import { accountRouter, authRouter } from './auth.js';
import { eventsRouter } from './events.js';
import { identifyRouter } from './identify.js';
import { incidentsRouter } from './incidents.js';
import { layersRouter } from './layers.js';
import { batchesRouter, checksRouter, sitesRouter } from './sites.js';
import { speciesRouter } from './species.js';
import { statsRouter } from './stats.js';
import { systemRouter } from './system.js';
import { measurementsRouter, photosRouter, treesRouter } from './trees.js';
import { usersRouter } from './users.js';

export const apiRouter = Router();

apiRouter.use('/', systemRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/account', accountRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/species', speciesRouter);
apiRouter.use('/identify', identifyRouter);
apiRouter.use('/trees', treesRouter);
apiRouter.use('/measurements', measurementsRouter);
apiRouter.use('/photos', photosRouter);
apiRouter.use('/sites', sitesRouter);
apiRouter.use('/batches', batchesRouter);
apiRouter.use('/checks', checksRouter);
apiRouter.use('/incidents', incidentsRouter);
apiRouter.use('/events', eventsRouter);
apiRouter.use('/articles', articlesRouter);
apiRouter.use('/layers', layersRouter);
apiRouter.use('/analysis', analysisRouter);
apiRouter.use('/stats', statsRouter);

apiRouter.use(() => {
  throw notFound('API endpoint');
});
