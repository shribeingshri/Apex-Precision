"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const path_1 = __importDefault(require("path"));
const env_1 = require("./config/env");
const rateLimit_1 = require("./middleware/rateLimit");
const security_1 = require("./middleware/security");
const auth_1 = require("./routes/auth");
const dashboard_1 = require("./routes/dashboard");
const leads_1 = require("./routes/leads");
const clients_1 = require("./routes/clients");
const projects_1 = require("./routes/projects");
const production_1 = require("./routes/production");
const quality_1 = require("./routes/quality");
const delivery_1 = require("./routes/delivery");
const invoices_1 = require("./routes/invoices");
const payments_1 = require("./routes/payments");
const expenses_1 = require("./routes/expenses");
const payroll_1 = require("./routes/payroll");
const retainers_1 = require("./routes/retainers");
const employees_1 = require("./routes/employees");
const tasks_1 = require("./routes/tasks");
const messages_1 = require("./routes/messages");
const email_logs_1 = require("./routes/email-logs");
const activity_1 = require("./routes/activity");
const reports_1 = require("./routes/reports");
const export_1 = require("./routes/export");
const settings_1 = require("./routes/settings");
const error_1 = require("./middleware/error");
const app = (0, express_1.default)();
const PORT = env_1.env.port;
app.disable('x-powered-by');
app.set('trust proxy', 1);
// Security Headers
app.use((0, helmet_1.default)({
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
    hsts: env_1.env.isProduction
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
}));
// Strict Origin Allowlist + Same-Origin CORS
app.use((0, cors_1.default)((req, callback) => {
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
    }
    catch {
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
        .filter((h) => Boolean(h))
        .map((h) => h.toLowerCase());
    const isSameHost = Boolean(originHost && forwardedHost && originHost === forwardedHost);
    const isVercelOwnHost = Boolean(originHost && vercelDeploymentHosts.includes(originHost));
    const isConfiguredOrigin = env_1.env.corsOrigins.includes(origin) ||
        (!env_1.env.isProduction && origin.startsWith('http://localhost:'));
    if (isSameHost || isVercelOwnHost || isConfiguredOrigin) {
        callback(null, { ...baseOptions, origin: true });
        return;
    }
    callback(Object.assign(new Error('Origin not permitted by CORS policy'), {
        status: 403,
        code: 'CORS_FORBIDDEN',
    }));
}));
app.use(express_1.default.json({ limit: '256kb' }));
app.use(security_1.sanitizeRequestInputs);
if (env_1.env.nodeEnv !== 'test') {
    app.use((0, morgan_1.default)(env_1.env.isProduction ? 'combined' : 'dev'));
}
// Baseline API Rate Limiter
app.use('/api', (0, rateLimit_1.createRateLimiter)({
    windowMs: 60 * 1000,
    max: 300,
    keyPrefix: 'api-global',
}));
// Block all API routes with explicit 503 JSON if required Vercel env vars are not configured
app.use('/api', (_req, res, next) => {
    if (env_1.envConfigurationError) {
        res.status(503).json({
            error: 'SERVICE_MISCONFIGURED',
            message: 'Server environment variables (DATABASE_URL, JWT_SECRET >= 32 chars) must be configured in Vercel Project Settings.',
        });
        return;
    }
    next();
});
// API Route Mounts
app.use('/api/auth', auth_1.authRouter);
app.use('/api/dashboard', dashboard_1.dashboardRouter);
app.use('/api/leads', leads_1.leadsRouter);
app.use('/api/clients', clients_1.clientsRouter);
app.use('/api/projects', projects_1.projectsRouter);
app.use('/api/production', production_1.productionRouter);
app.use('/api/quality', quality_1.qualityRouter);
app.use('/api/delivery', delivery_1.deliveryRouter);
app.use('/api/invoices', invoices_1.invoicesRouter);
app.use('/api/payments', payments_1.paymentsRouter);
app.use('/api/expenses', expenses_1.expensesRouter);
app.use('/api/payroll', payroll_1.payrollRouter);
app.use('/api/retainers', retainers_1.retainersRouter);
app.use('/api/employees', employees_1.employeesRouter);
app.use('/api/tasks', tasks_1.tasksRouter);
app.use('/api/messages', messages_1.messagesRouter);
app.use('/api/email-logs', email_logs_1.emailLogsRouter);
app.use('/api/activity', activity_1.activityRouter);
app.use('/api/reports', reports_1.reportsRouter);
app.use('/api/export', export_1.exportRouter);
app.use('/api/settings', settings_1.settingsRouter);
// Root healthcheck (minimal non-sensitive payload)
app.get('/api/health', (_req, res) => {
    res.json({
        status: 'ONLINE',
        storageMode: env_1.env.useEmbeddedDb ? 'EMBEDDED_SHOWCASE' : 'POSTGRESQL',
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
    const clientDistPath = path_1.default.resolve(__dirname, '../../client/dist');
    app.use(express_1.default.static(clientDistPath, {
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                res.setHeader('Pragma', 'no-cache');
                res.setHeader('Expires', '0');
            }
        },
    }));
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
            return next();
        }
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path_1.default.join(clientDistPath, 'index.html'), (err) => {
            if (err) {
                res.status(404).send('Manufacturing ERP Client build not found');
            }
        });
    });
}
// Central Error Handler
app.use(error_1.errorHandler);
if (env_1.env.nodeEnv !== 'test' && !process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`[Manufacturing ERP] Server running on port ${PORT} (${env_1.env.nodeEnv})`);
    });
}
exports.default = app;
