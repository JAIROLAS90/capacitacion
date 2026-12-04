import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { authenticate, requireRole } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { learnerRouter } from './routes/learner.js';
import { adminUsersRouter } from './routes/admin-users.js';
import { adminContentRouter } from './routes/admin-content.js';
import { adminStatsRouter } from './routes/admin-stats.js';
import { publicRouter } from './routes/public.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Cabeceras de seguridad. La API solo devuelve JSON: CSP lo más restrictiva posible.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: config.isProd ? { maxAge: 31_536_000, includeSubDomains: true } : false
    })
  );

  // CORS con lista blanca explícita (nunca "*" con credenciales).
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
      maxAge: 600
    })
  );

  app.use(express.json({ limit: '300kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Límite global de peticiones por IP.
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/public', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api', authenticate(), learnerRouter);
  app.use('/api/admin', authenticate(), requireRole('ADMIN'), adminUsersRouter, adminContentRouter, adminStatsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
