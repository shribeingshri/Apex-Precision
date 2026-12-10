import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';

import { env, envConfigurationError } from './config/env';
import { createRateLimiter } from './middleware/rateLimit';
import { sanitizeRequestInputs } from './middleware/security';
import { authRouter } from './routes/auth';
import { dashboardRouter } from './routes/dashboard';
import { leadsRouter } from './routes/leads';
import { clientsRouter } from './routes/clients';
import { projectsRouter } from './routes/projects';
import { productionRouter } from './routes/production';
import { qualityRouter } from './routes/quality';
import { deliveryRouter } from './routes/delivery';
import { invoicesRouter } from './routes/invoices';
import { paymentsRouter } from './routes/payments';
import { expensesRouter } from './routes/expenses';
import { payrollRouter } from './routes/payroll';
import { retainersRouter } from './routes/retainers';
import { employeesRouter } from './routes/employees';
import { tasksRouter } from './routes/tasks';
import { messagesRouter } from './routes/messages';
import { emailLogsRouter } from './routes/email-logs';
import { activityRouter } from './routes/activity';
import { reportsRouter } from './routes/reports';
import { exportRouter } from './routes/export';
import { settingsRouter } from './routes/settings';
import { errorHandler } from './middleware/error';

const app = express();
const PORT = env.port;

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security Headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: env.isProduction
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  })
);

// Strict Origin Allowlist + Same-Origin CORS
app.use(
  cors((req, callback) => {
    const origin = req.header('Origin');
    const baseOptions = {
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    };

    // Allow requests without an Origin header (e.g. curl, server-to-server, same-origin GET)
    if (!origin) {
      callback(null, { ...baseOptions, origin: false });
      return;
    }

    let originHost = '';
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      originHost = '';
    }

    const forwardedHost = (req.header('x-forwarded-host') || req.header('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();

    const vercelDeploymentHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .filter((h): h is string => Boolean(h))
      .map((h) => h.toLowerCase());

    const isSameHost = Boolean(originHost && forwardedHost && originHost === forwardedHost);
    const isVercelOwnHost = Boolean(originHost && vercelDeploymentHosts.includes(originHost));
    const isConfiguredOrigin =
      env.corsOrigins.includes(origin) ||
      (!env.isProduction && origin.startsWith('http://localhost:'));

    if (isSameHost || isVercelOwnHost || isConfiguredOrigin) {
      callback(null, { ...baseOptions, origin: true });
      return;
    }

    callback(
      Object.assign(new Error('Origin not permitted by CORS policy'), {
        status: 403,
        code: 'CORS_FORBIDDEN',
      })
    );
  })
);

app.use(express.json({ limit: '256kb' }));
app.use(sanitizeRequestInputs);

if (env.nodeEnv !== 'test') {
  app.use(morgan(env.isProduction ? 'combined' : 'dev'));
}

// Baseline API Rate Limiter
app.use(
  '/api',
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 300,
    keyPrefix: 'api-global',
  })
);

// Block all API routes with explicit 503 JSON if required Vercel env vars are not configured
app.use('/api', (_req, res, next) => {
  if (envConfigurationError) {
    res.status(503).json({
      error: 'SERVICE_MISCONFIGURED',
      message:
        'Server environment variables (DATABASE_URL, JWT_SECRET >= 32 chars) must be configured in Vercel Project Settings.',
    });
    return;
  }
  next();
});

// API Route Mounts
app.use('/api/auth', authRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/leads', leadsRouter);
app.use('/api/clients', clientsRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/production', productionRouter);
app.use('/api/quality', qualityRouter);
app.use('/api/delivery', deliveryRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/expenses', expensesRouter);
app.use('/api/payroll', payrollRouter);
app.use('/api/retainers', retainersRouter);
app.use('/api/employees', employeesRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/messages', messagesRouter);
app.use('/api/email-logs', emailLogsRouter);
app.use('/api/activity', activityRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/export', exportRouter);
app.use('/api/settings', settingsRouter);

// Root healthcheck (minimal non-sensitive payload)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ONLINE',
    storageMode: env.useEmbeddedDb ? 'EMBEDDED_SHOWCASE' : 'POSTGRESQL',
    timestamp: new Date().toISOString(),
  });
});

// Return JSON 404 for unmatched /api routes
app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Serve frontend build locally/standalone when not running as an isolated Vercel service
if (!process.env.VERCEL) {
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  app.use(
    express.static(clientDistPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      },
    })
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
      if (err) {
        res.status(404).send('Manufacturing ERP Client build not found');
      }
    });
  });
}

// Central Error Handler
app.use(errorHandler);

if (env.nodeEnv !== 'test' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`[Manufacturing ERP] Server running on port ${PORT} (${env.nodeEnv})`);
  });
}

export default app;
