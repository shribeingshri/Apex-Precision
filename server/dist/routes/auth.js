"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StrongPasswordSchema = exports.authRouter = void 0;
const crypto_1 = __importDefault(require("crypto"));
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const zod_1 = require("zod");
const db_1 = require("../utils/db");
const env_1 = require("../config/env");
const auth_1 = require("../middleware/auth");
const rateLimit_1 = require("../middleware/rateLimit");
const security_1 = require("../middleware/security");
const client_1 = require("@prisma/client");
const rbac_1 = require("../utils/rbac");
const authorization_1 = require("../services/authorization");
const audit_1 = require("../utils/audit");
const totp_1 = require("../utils/totp");
exports.authRouter = (0, express_1.Router)();
const MAX_FAILED_ATTEMPTS = 5;
const BASE_LOCKOUT_MINUTES = 15;
const INVITATION_EXPIRY_HOURS = 48;
const PASSWORD_RESET_EXPIRY_MINUTES = 30;
// Precomputed dummy bcrypt hash to equalize timing when email does not exist
const DUMMY_BCRYPT_HASH = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';
const loginRateLimiter = (0, rateLimit_1.createRateLimiter)({
    windowMs: 60 * 1000,
    max: 20,
    keyPrefix: 'auth-login',
    message: 'Too many authentication attempts from this IP. Please wait 60 seconds.',
});
const recoveryRateLimiter = (0, rateLimit_1.createRateLimiter)({
    windowMs: 5 * 60 * 1000,
    max: 10,
    keyPrefix: 'auth-recovery',
    message: 'Too many recovery or token requests. Please try again later.',
});
exports.StrongPasswordSchema = zod_1.z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password cannot exceed 128 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');
const LoginSchema = zod_1.z.object({
    email: zod_1.z.string().email('Please enter a valid work email address'),
    password: zod_1.z.string().min(6, 'Password is required'),
    rememberMe: zod_1.z.boolean().optional().default(false),
    mfaCode: zod_1.z.string().trim().optional(),
});
const BootstrapAdminSchema = zod_1.z.object({
    setupToken: zod_1.z.string().min(16, 'Valid bootstrap setup token is required'),
    fullName: zod_1.z.string().min(2, 'Administrator full name is required'),
    email: zod_1.z.string().email('Valid work email is required'),
    password: exports.StrongPasswordSchema,
});
const InvitationCreateSchema = zod_1.z.object({
    email: zod_1.z.string().email('Valid work email is required'),
    fullName: zod_1.z.string().min(2, 'Full name is required'),
    role: zod_1.z.nativeEnum(client_1.Role).default(client_1.Role.EMPLOYEE),
    departmentId: zod_1.z.string().uuid().optional().nullable(),
    designation: zod_1.z.string().min(2).optional().nullable(),
    facilityCode: zod_1.z.string().min(2).max(32).optional().nullable(),
    businessUnit: zod_1.z.string().min(2).max(64).optional().nullable(),
    expiresInHours: zod_1.z.number().int().min(1).max(168).optional().default(INVITATION_EXPIRY_HOURS),
});
const AcceptInvitationSchema = zod_1.z.object({
    token: zod_1.z.string().min(20, 'Valid invitation token is required'),
    password: exports.StrongPasswordSchema,
    phone: zod_1.z.string().min(7).optional(),
});
const CreateUserSchema = zod_1.z.object({
    fullName: zod_1.z.string().min(2),
    email: zod_1.z.string().email(),
    password: exports.StrongPasswordSchema,
    role: zod_1.z.nativeEnum(client_1.Role).default(client_1.Role.EMPLOYEE),
    facilityCode: zod_1.z.string().optional().nullable(),
    departmentScopeId: zod_1.z.string().uuid().optional().nullable(),
    businessUnit: zod_1.z.string().optional().nullable(),
});
const UpdateUserRoleSchema = zod_1.z.object({
    role: zod_1.z.nativeEnum(client_1.Role),
    facilityCode: zod_1.z.string().optional().nullable(),
    departmentScopeId: zod_1.z.string().uuid().optional().nullable(),
    businessUnit: zod_1.z.string().optional().nullable(),
    customPermissions: zod_1.z
        .array(zod_1.z.string().refine((p) => rbac_1.ALL_PERMISSIONS.includes(p)))
        .optional(),
    reason: zod_1.z.string().min(3, 'Audit reason is required for role or permission changes'),
});
const ChangePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(1),
    newPassword: exports.StrongPasswordSchema,
});
const ForgotPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().email(),
});
const ResetPasswordSchema = zod_1.z.object({
    token: zod_1.z.string().min(20, 'Valid reset token is required'),
    newPassword: exports.StrongPasswordSchema,
});
const MfaCodeSchema = zod_1.z.object({
    code: zod_1.z.string().min(6, 'Valid 6-digit MFA code or backup code is required'),
});
const MfaDisableSchema = zod_1.z.object({
    password: zod_1.z.string().min(1, 'Current password is required'),
    code: zod_1.z.string().min(6, 'Valid 6-digit MFA code or backup code is required'),
});
function signAccessToken(payload) {
    const signOpts = {
        expiresIn: env_1.env.accessTokenTtl,
    };
    return jsonwebtoken_1.default.sign({ ...payload, type: 'access' }, env_1.env.accessTokenSecret, signOpts);
}
async function issueSessionAndTokens(params) {
    const rawRefreshToken = crypto_1.default.randomBytes(48).toString('hex');
    const refreshTokenHash = (0, totp_1.hashToken)(rawRefreshToken);
    const ttlDays = params.rememberMe ? env_1.env.refreshTokenTtlDays : 1;
    const maxAgeMs = ttlDays * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + maxAgeMs);
    const session = await db_1.prisma.session.create({
        data: {
            userId: params.user.id,
            refreshTokenHash,
            ipAddress: params.req.ip,
            userAgent: String(params.req.headers['user-agent'] || '').slice(0, 255) || null,
            expiresAt,
        },
    });
    const accessToken = signAccessToken({
        id: params.user.id,
        email: params.user.email,
        role: params.user.role,
        sid: session.id,
    });
    (0, security_1.setRefreshTokenCookie)(params.res, rawRefreshToken, maxAgeMs);
    return {
        accessToken,
        refreshToken: rawRefreshToken,
        sessionId: session.id,
        expiresAt,
    };
}
function timingSafeStringMatch(expected, actual) {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(actual, 'utf8');
    if (a.length !== b.length)
        return false;
    return crypto_1.default.timingSafeEqual(a, b);
}
// ─── 1. Bootstrap Status & One-Time Initial Super Admin Provisioning ─────────
exports.authRouter.get('/bootstrap-status', async (_req, res) => {
    try {
        const userCount = await db_1.prisma.user.count();
        res.json({ initialized: userCount > 0 });
    }
    catch {
        res.status(500).json({ error: 'SERVER_ERROR', message: 'Unable to check initialization status.' });
    }
});
exports.authRouter.post('/bootstrap-admin', recoveryRateLimiter, async (req, res) => {
    try {
        if (!env_1.env.bootstrapSetupToken) {
            res.status(403).json({
                error: 'BOOTSTRAP_DISABLED',
                message: 'BOOTSTRAP_SETUP_TOKEN is not configured on this server.',
            });
            return;
        }
        const data = BootstrapAdminSchema.parse(req.body);
        if (!timingSafeStringMatch(env_1.env.bootstrapSetupToken, data.setupToken)) {
            res.status(403).json({
                error: 'INVALID_BOOTSTRAP_TOKEN',
                message: 'Invalid bootstrap setup token.',
            });
            return;
        }
        const existingCount = await db_1.prisma.user.count();
        if (existingCount > 0) {
            res.status(409).json({
                error: 'ALREADY_INITIALIZED',
                message: 'System already has provisioned user accounts. Bootstrap endpoint is locked.',
            });
            return;
        }
        const normalizedEmail = data.email.trim().toLowerCase();
        const passwordHash = await bcryptjs_1.default.hash(data.password, 12);
        const created = await db_1.prisma.$transaction(async (tx) => {
            const execDept = await tx.department.upsert({
                where: { name: 'Executive Management' },
                update: {},
                create: {
                    name: 'Executive Management',
                    description: 'Corporate governance and system administration',
                },
            });
            const employee = await tx.employee.create({
                data: {
                    employeeCode: 'EMP-001',
                    name: data.fullName.trim(),
                    email: normalizedEmail,
                    phone: '+00 00000 00000',
                    departmentId: execDept.id,
                    designation: 'System Administrator',
                    joiningDate: new Date(),
                },
            });
            const adminUser = await tx.user.create({
                data: {
                    email: normalizedEmail,
                    fullName: data.fullName.trim(),
                    passwordHash,
                    role: client_1.Role.SUPER_ADMIN,
                    isActive: true,
                    employeeId: employee.id,
                    lastLoginAt: new Date(),
                },
            });
            await (0, authorization_1.recordPermissionAudit)({
                actorId: adminUser.id,
                actorEmail: adminUser.email,
                targetUserId: adminUser.id,
                targetEmail: adminUser.email,
                action: 'BOOTSTRAP_SUPER_ADMIN',
                newRole: client_1.Role.SUPER_ADMIN,
                reason: 'Initial system bootstrap provisioning',
                ipAddress: req.ip,
            }, tx);
            return adminUser;
        });
        await (0, audit_1.logActivity)({
            userId: created.id,
            userName: created.fullName,
            action: 'BOOTSTRAP_SUPER_ADMIN',
            entity: 'User',
            entityId: created.id,
            details: `Provisioned initial SUPER_ADMIN account (${created.email})`,
            ipAddress: req.ip,
        });
        const tokens = await issueSessionAndTokens({
            user: created,
            rememberMe: false,
            req,
            res,
        });
        res.status(201).json({
            token: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            sessionExpiresIn: env_1.env.accessTokenTtl,
            user: {
                id: created.id,
                email: created.email,
                fullName: created.fullName,
                role: created.role,
                mfaEnabled: false,
                permissions: (0, rbac_1.resolvePermissions)(created.role),
            },
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Invalid bootstrap payload.',
                details: err.errors,
            });
            return;
        }
        res.status(500).json({ error: 'BOOTSTRAP_ERROR', message: 'Failed to bootstrap administrator.' });
    }
});
// ─── 2. Block Unrestricted Public Self-Registration ──────────────────────────
exports.authRouter.post('/register', (_req, res) => {
    res.status(403).json({
        error: 'PUBLIC_REGISTRATION_DISABLED',
        message: 'Public self-registration is disabled for security. Accounts must be provisioned via administrator invitation.',
    });
});
// ─── 3. Login with Lockout, Optional TOTP MFA, and Session Creation ──────────
exports.authRouter.post('/login', loginRateLimiter, async (req, res) => {
    try {
        const { email, password, rememberMe, mfaCode } = LoginSchema.parse(req.body);
        const normalizedEmail = email.trim().toLowerCase();
        const user = await db_1.prisma.user.findUnique({
            where: { email: normalizedEmail },
            include: {
                employee: {
                    select: {
                        id: true,
                        employeeCode: true,
                        designation: true,
                        department: { select: { name: true } },
                    },
                },
            },
        });
        if (!user) {
            // Equalize response time against valid email bcrypt check
            await bcryptjs_1.default.compare(password, DUMMY_BCRYPT_HASH);
            res.status(401).json({
                error: 'INVALID_CREDENTIALS',
                message: 'Invalid email or password.',
            });
            return;
        }
        if (!user.isActive) {
            res.status(403).json({
                error: 'ACCOUNT_DISABLED',
                message: 'This account has been deactivated by an administrator.',
            });
            return;
        }
        if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
            const remainingSeconds = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 1000);
            res.status(429).json({
                error: 'ACCOUNT_LOCKED',
                message: `Account temporarily locked due to repeated failed attempts. Try again in ${remainingSeconds} seconds.`,
                lockedUntil: user.lockedUntil,
                remainingSeconds,
            });
            return;
        }
        const isMatch = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!isMatch) {
            const attempts = (user.failedLoginAttempts || 0) + 1;
            const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;
            const multiplier = Math.max(1, Math.floor(attempts / MAX_FAILED_ATTEMPTS));
            const lockMinutes = BASE_LOCKOUT_MINUTES * multiplier;
            const lockedUntil = shouldLock ? new Date(Date.now() + lockMinutes * 60 * 1000) : null;
            await db_1.prisma.user.update({
                where: { id: user.id },
                data: {
                    failedLoginAttempts: attempts,
                    lockedUntil,
                },
            });
            await (0, audit_1.logActivity)({
                userId: user.id,
                userName: user.fullName,
                action: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
                entity: 'User',
                entityId: user.id,
                details: shouldLock
                    ? `Account locked for ${lockMinutes} minutes after ${attempts} failed login attempts`
                    : `Failed login attempt ${attempts}/${MAX_FAILED_ATTEMPTS}`,
                ipAddress: req.ip,
            });
            if (shouldLock) {
                res.status(429).json({
                    error: 'ACCOUNT_LOCKED',
                    message: `Account locked for ${lockMinutes} minutes due to ${MAX_FAILED_ATTEMPTS} consecutive failed attempts.`,
                    lockedUntil,
                });
                return;
            }
            res.status(401).json({
                error: 'INVALID_CREDENTIALS',
                message: 'Invalid email or password.',
                attemptsRemaining: MAX_FAILED_ATTEMPTS - attempts,
            });
            return;
        }
        // Verify MFA when enabled on the account
        if (user.mfaEnabled && user.mfaSecretEncrypted) {
            if (!mfaCode) {
                res.status(401).json({
                    error: 'MFA_REQUIRED',
                    message: 'Multi-factor authentication code is required for this account.',
                    mfaRequired: true,
                });
                return;
            }
            const secret = (0, totp_1.decryptMfaSecret)(user.mfaSecretEncrypted);
            const validTotp = (0, totp_1.verifyTotpCode)(secret, mfaCode);
            let usedBackupHash = null;
            if (!validTotp) {
                const candidateHash = (0, totp_1.hashToken)(mfaCode.trim().toUpperCase());
                if (user.mfaBackupCodes.includes(candidateHash)) {
                    usedBackupHash = candidateHash;
                }
            }
            if (!validTotp && !usedBackupHash) {
                await (0, audit_1.logActivity)({
                    userId: user.id,
                    userName: user.fullName,
                    action: 'MFA_FAILED',
                    entity: 'User',
                    entityId: user.id,
                    details: 'Invalid MFA verification code supplied during sign-in',
                    ipAddress: req.ip,
                });
                res.status(401).json({
                    error: 'INVALID_MFA_CODE',
                    message: 'Invalid verification code. Enter a valid 6-digit authenticator or backup code.',
                    mfaRequired: true,
                });
                return;
            }
            if (usedBackupHash) {
                await db_1.prisma.user.update({
                    where: { id: user.id },
                    data: {
                        mfaBackupCodes: user.mfaBackupCodes.filter((h) => h !== usedBackupHash),
                    },
                });
            }
        }
        const now = new Date();
        await db_1.prisma.user.update({
            where: { id: user.id },
            data: {
                failedLoginAttempts: 0,
                lockedUntil: null,
                lastLoginAt: now,
            },
        });
        const tokens = await issueSessionAndTokens({
            user,
            rememberMe,
            req,
            res,
        });
        await (0, audit_1.logActivity)({
            userId: user.id,
            userName: user.fullName,
            action: 'LOGIN',
            entity: 'User',
            entityId: user.id,
            details: `Authenticated session ${tokens.sessionId} established (${user.role})`,
            ipAddress: req.ip,
        });
        res.json({
            token: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            sessionId: tokens.sessionId,
            sessionExpiresIn: env_1.env.accessTokenTtl,
            lastLoginAt: now.toISOString(),
            user: {
                id: user.id,
                email: user.email,
                fullName: user.fullName,
                role: user.role,
                mfaEnabled: user.mfaEnabled,
                facilityCode: user.facilityCode,
                departmentScopeId: user.departmentScopeId,
                businessUnit: user.businessUnit,
                permissions: (0, rbac_1.resolvePermissions)(user.role, user.customPermissions),
                employee: user.employee,
            },
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Email and password are required.',
            });
            return;
        }
        res.status(500).json({ error: 'SERVER_ERROR', message: 'Authentication request failed.' });
    }
});
// ─── 4. Refresh-Token Rotation, Reuse Detection & Session Revocation ─────────
exports.authRouter.post('/refresh', recoveryRateLimiter, async (req, res) => {
    try {
        const cookies = (0, security_1.parseCookies)(req);
        const rawToken = (typeof req.body?.refreshToken === 'string' && req.body.refreshToken.trim()) ||
            cookies[security_1.REFRESH_COOKIE_NAME];
        if (!rawToken) {
            res.status(401).json({
                error: 'REFRESH_TOKEN_REQUIRED',
                message: 'Refresh token is required.',
            });
            return;
        }
        const incomingHash = (0, totp_1.hashToken)(rawToken);
        // Check active token match first
        const session = await db_1.prisma.session.findUnique({
            where: { refreshTokenHash: incomingHash },
            include: {
                user: {
                    select: {
                        id: true,
                        email: true,
                        fullName: true,
                        role: true,
                        isActive: true,
                        mfaEnabled: true,
                        facilityCode: true,
                        departmentScopeId: true,
                        businessUnit: true,
                        customPermissions: true,
                    },
                },
            },
        });
        if (!session) {
            // Detect replay of an already-rotated previous refresh token
            const reusedSession = await db_1.prisma.session.findFirst({
                where: { previousTokenHash: incomingHash },
            });
            if (reusedSession) {
                await db_1.prisma.session.updateMany({
                    where: { tokenFamily: reusedSession.tokenFamily, revokedAt: null },
                    data: {
                        revokedAt: new Date(),
                        revokeReason: 'REFRESH_TOKEN_REUSE_DETECTED',
                    },
                });
                await (0, audit_1.logActivity)({
                    userId: reusedSession.userId,
                    userName: 'Security Monitor',
                    action: 'REFRESH_TOKEN_REUSE_DETECTED',
                    entity: 'Session',
                    entityId: reusedSession.id,
                    details: `Revoked session family ${reusedSession.tokenFamily} due to replayed refresh token`,
                    ipAddress: req.ip,
                });
                (0, security_1.clearRefreshTokenCookie)(res);
                res.status(401).json({
                    error: 'TOKEN_REUSE_DETECTED',
                    message: 'Compromised or replayed refresh token detected. Session has been revoked.',
                });
                return;
            }
            (0, security_1.clearRefreshTokenCookie)(res);
            res.status(401).json({
                error: 'INVALID_REFRESH_TOKEN',
                message: 'Invalid or unknown refresh token.',
            });
            return;
        }
        if (session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive) {
            (0, security_1.clearRefreshTokenCookie)(res);
            res.status(401).json({
                error: 'SESSION_EXPIRED',
                message: 'Session has expired or been revoked. Please sign in again.',
            });
            return;
        }
        // Rotate refresh token atomically
        const nextRawRefresh = crypto_1.default.randomBytes(48).toString('hex');
        const nextHash = (0, totp_1.hashToken)(nextRawRefresh);
        const remainingMs = Math.max(60_000, session.expiresAt.getTime() - Date.now());
        await db_1.prisma.session.update({
            where: { id: session.id },
            data: {
                previousTokenHash: incomingHash,
                refreshTokenHash: nextHash,
                lastUsedAt: new Date(),
                ipAddress: req.ip,
            },
        });
        (0, security_1.setRefreshTokenCookie)(res, nextRawRefresh, remainingMs);
        const accessToken = signAccessToken({
            id: session.user.id,
            email: session.user.email,
            role: session.user.role,
            sid: session.id,
        });
        res.json({
            token: accessToken,
            refreshToken: nextRawRefresh,
            sessionId: session.id,
            sessionExpiresIn: env_1.env.accessTokenTtl,
            user: {
                id: session.user.id,
                email: session.user.email,
                fullName: session.user.fullName,
                role: session.user.role,
                mfaEnabled: session.user.mfaEnabled,
                facilityCode: session.user.facilityCode,
                departmentScopeId: session.user.departmentScopeId,
                businessUnit: session.user.businessUnit,
                permissions: (0, rbac_1.resolvePermissions)(session.user.role, session.user.customPermissions),
            },
        });
    }
    catch {
        res.status(500).json({ error: 'REFRESH_ERROR', message: 'Failed to refresh session.' });
    }
});
exports.authRouter.post('/logout', auth_1.authenticateToken, async (req, res) => {
    try {
        const cookies = (0, security_1.parseCookies)(req);
        const rawRefresh = req.body?.refreshToken || cookies[security_1.REFRESH_COOKIE_NAME];
        if (req.user?.sessionId) {
            await db_1.prisma.session.updateMany({
                where: { id: req.user.sessionId, userId: req.user.id, revokedAt: null },
                data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT' },
            });
        }
        else if (typeof rawRefresh === 'string' && rawRefresh.length > 0) {
            await db_1.prisma.session.updateMany({
                where: { refreshTokenHash: (0, totp_1.hashToken)(rawRefresh), userId: req.user.id, revokedAt: null },
                data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT' },
            });
        }
        (0, security_1.clearRefreshTokenCookie)(res);
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'LOGOUT',
            entity: 'Session',
            entityId: req.user.sessionId || req.user.id,
            details: `User ${req.user.email} signed out and revoked session`,
            ipAddress: req.ip,
        });
        res.json({ message: 'Signed out and session revoked.' });
    }
    catch {
        res.status(500).json({ error: 'LOGOUT_ERROR', message: 'Unable to revoke session.' });
    }
});
exports.authRouter.post('/logout-all', auth_1.authenticateToken, async (req, res) => {
    try {
        const result = await db_1.prisma.session.updateMany({
            where: { userId: req.user.id, revokedAt: null },
            data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT_ALL' },
        });
        (0, security_1.clearRefreshTokenCookie)(res);
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'LOGOUT_ALL_SESSIONS',
            entity: 'User',
            entityId: req.user.id,
            details: `Revoked ${result.count} active session(s) for ${req.user.email}`,
            ipAddress: req.ip,
        });
        res.json({ message: 'All active sessions have been revoked.', revokedCount: result.count });
    }
    catch {
        res.status(500).json({ error: 'LOGOUT_ALL_ERROR', message: 'Failed to revoke sessions.' });
    }
});
exports.authRouter.get('/sessions', auth_1.authenticateToken, async (req, res) => {
    try {
        const sessions = await db_1.prisma.session.findMany({
            where: {
                userId: req.user.id,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            select: {
                id: true,
                ipAddress: true,
                userAgent: true,
                lastUsedAt: true,
                expiresAt: true,
                createdAt: true,
            },
            orderBy: { lastUsedAt: 'desc' },
        });
        res.json(sessions.map((s) => ({
            ...s,
            isCurrent: s.id === req.user.sessionId,
        })));
    }
    catch {
        res.status(500).json({ error: 'SESSIONS_FETCH_ERROR', message: 'Unable to list sessions.' });
    }
});
exports.authRouter.delete('/sessions/:sessionId', auth_1.authenticateToken, async (req, res) => {
    try {
        const sessionId = String(req.params.sessionId);
        const updated = await db_1.prisma.session.updateMany({
            where: { id: sessionId, userId: req.user.id, revokedAt: null },
            data: { revokedAt: new Date(), revokeReason: 'MANUAL_SESSION_REVOKE' },
        });
        if (updated.count === 0) {
            res.status(404).json({ error: 'SESSION_NOT_FOUND', message: 'Active session not found.' });
            return;
        }
        res.json({ message: 'Session revoked.' });
    }
    catch {
        res.status(500).json({ error: 'SESSION_REVOKE_ERROR', message: 'Failed to revoke session.' });
    }
});
// ─── 5. Optional Multi-Factor Authentication (RFC 6238 TOTP) ─────────────────
exports.authRouter.post('/mfa/setup', auth_1.authenticateToken, async (req, res) => {
    try {
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user) {
            res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User not found.' });
            return;
        }
        if (user.mfaEnabled) {
            res.status(400).json({
                error: 'MFA_ALREADY_ENABLED',
                message: 'MFA is already enabled on this account.',
            });
            return;
        }
        const secret = (0, totp_1.generateTotpSecret)();
        const otpauthUri = (0, totp_1.buildOtpAuthUri)({ secret, email: user.email });
        await db_1.prisma.user.update({
            where: { id: user.id },
            data: { mfaSecretEncrypted: (0, totp_1.encryptMfaSecret)(secret) },
        });
        res.json({
            secret,
            otpauthUri,
            message: 'Scan or enter this secret in your authenticator app, then verify with a 6-digit code.',
        });
    }
    catch {
        res.status(500).json({ error: 'MFA_SETUP_ERROR', message: 'Failed to initialize MFA setup.' });
    }
});
exports.authRouter.post('/mfa/enable', auth_1.authenticateToken, async (req, res) => {
    try {
        const { code } = MfaCodeSchema.parse(req.body);
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user || !user.mfaSecretEncrypted) {
            res.status(400).json({
                error: 'MFA_NOT_INITIALIZED',
                message: 'Run /api/auth/mfa/setup before enabling MFA.',
            });
            return;
        }
        const secret = (0, totp_1.decryptMfaSecret)(user.mfaSecretEncrypted);
        if (!(0, totp_1.verifyTotpCode)(secret, code)) {
            res.status(400).json({
                error: 'INVALID_MFA_CODE',
                message: 'Verification code is invalid or expired.',
            });
            return;
        }
        const { plainCodes, hashedCodes } = (0, totp_1.generateBackupCodes)(8);
        await db_1.prisma.user.update({
            where: { id: user.id },
            data: {
                mfaEnabled: true,
                mfaBackupCodes: hashedCodes,
            },
        });
        await (0, audit_1.logActivity)({
            userId: user.id,
            userName: user.fullName,
            action: 'MFA_ENABLED',
            entity: 'User',
            entityId: user.id,
            details: `Enabled TOTP multi-factor authentication for ${user.email}`,
            ipAddress: req.ip,
        });
        res.json({
            mfaEnabled: true,
            backupCodes: plainCodes,
            message: 'Multi-factor authentication enabled. Store your backup codes securely.',
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({ error: 'VALIDATION_ERROR', message: err.errors[0]?.message });
            return;
        }
        res.status(500).json({ error: 'MFA_ENABLE_ERROR', message: 'Failed to enable MFA.' });
    }
});
exports.authRouter.post('/mfa/disable', auth_1.authenticateToken, async (req, res) => {
    try {
        const { password, code } = MfaDisableSchema.parse(req.body);
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
            res.status(400).json({ error: 'MFA_NOT_ENABLED', message: 'MFA is not active.' });
            return;
        }
        const validPassword = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!validPassword) {
            res.status(401).json({ error: 'INVALID_PASSWORD', message: 'Current password is incorrect.' });
            return;
        }
        const secret = (0, totp_1.decryptMfaSecret)(user.mfaSecretEncrypted);
        const validTotp = (0, totp_1.verifyTotpCode)(secret, code);
        const validBackup = user.mfaBackupCodes.includes((0, totp_1.hashToken)(code.trim().toUpperCase()));
        if (!validTotp && !validBackup) {
            res.status(401).json({ error: 'INVALID_MFA_CODE', message: 'Invalid MFA or backup code.' });
            return;
        }
        await db_1.prisma.user.update({
            where: { id: user.id },
            data: {
                mfaEnabled: false,
                mfaSecretEncrypted: null,
                mfaBackupCodes: [],
            },
        });
        await (0, audit_1.logActivity)({
            userId: user.id,
            userName: user.fullName,
            action: 'MFA_DISABLED',
            entity: 'User',
            entityId: user.id,
            details: `Disabled MFA for ${user.email}`,
            ipAddress: req.ip,
        });
        res.json({ mfaEnabled: false, message: 'Multi-factor authentication disabled.' });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({ error: 'VALIDATION_ERROR', message: err.errors[0]?.message });
            return;
        }
        res.status(500).json({ error: 'MFA_DISABLE_ERROR', message: 'Failed to disable MFA.' });
    }
});
// ─── 6. Password Change & Non-Enumerating Password Recovery ──────────────────
exports.authRouter.post('/change-password', auth_1.authenticateToken, async (req, res) => {
    try {
        const data = ChangePasswordSchema.parse(req.body);
        const user = await db_1.prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user) {
            res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User not found.' });
            return;
        }
        const isMatch = await bcryptjs_1.default.compare(data.currentPassword, user.passwordHash);
        if (!isMatch) {
            res.status(401).json({ error: 'INVALID_PASSWORD', message: 'Current password is incorrect.' });
            return;
        }
        const newHash = await bcryptjs_1.default.hash(data.newPassword, 12);
        const now = new Date();
        await db_1.prisma.$transaction([
            db_1.prisma.user.update({
                where: { id: user.id },
                data: { passwordHash: newHash, passwordChangedAt: now },
            }),
            db_1.prisma.session.updateMany({
                where: {
                    userId: user.id,
                    revokedAt: null,
                    ...(req.user.sessionId ? { id: { not: req.user.sessionId } } : {}),
                },
                data: { revokedAt: now, revokeReason: 'PASSWORD_CHANGED' },
            }),
        ]);
        await (0, audit_1.logActivity)({
            userId: user.id,
            userName: user.fullName,
            action: 'PASSWORD_CHANGED',
            entity: 'User',
            entityId: user.id,
            details: `Password rotated and peer sessions invalidated for ${user.email}`,
            ipAddress: req.ip,
        });
        res.json({ message: 'Password updated successfully.' });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Password does not meet security requirements.',
            });
            return;
        }
        res.status(500).json({ error: 'SERVER_ERROR', message: 'Unable to update password.' });
    }
});
exports.authRouter.post('/forgot-password', recoveryRateLimiter, async (req, res) => {
    try {
        const { email } = ForgotPasswordSchema.parse(req.body);
        const normalizedEmail = email.trim().toLowerCase();
        const user = await db_1.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (user && user.isActive) {
            const rawResetToken = crypto_1.default.randomBytes(32).toString('hex');
            const tokenHash = (0, totp_1.hashToken)(rawResetToken);
            const expiresAt = new Date(Date.now() + PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000);
            await db_1.prisma.$transaction([
                db_1.prisma.passwordResetToken.updateMany({
                    where: { userId: user.id, usedAt: null },
                    data: { usedAt: new Date() },
                }),
                db_1.prisma.passwordResetToken.create({
                    data: {
                        userId: user.id,
                        tokenHash,
                        ipAddress: req.ip,
                        expiresAt,
                    },
                }),
                db_1.prisma.emailLog.create({
                    data: {
                        recipient: user.email,
                        sender: 'security@apexprecision.internal',
                        subject: 'Password Reset Instructions — Apex Precision ERP',
                        messagePreview: `A password reset was requested for ${user.email}. Token expires in ${PASSWORD_RESET_EXPIRY_MINUTES} minutes.`,
                        category: 'SECURITY_PASSWORD_RESET',
                        status: 'SIMULATED',
                        providerResponse: 'SIMULATED: Reset token generated and stored as SHA-256 hash.',
                    },
                }),
            ]);
            await (0, audit_1.logActivity)({
                userId: user.id,
                userName: user.fullName,
                action: 'PASSWORD_RESET_REQUESTED',
                entity: 'User',
                entityId: user.id,
                details: `Password reset token requested for ${user.email}`,
                ipAddress: req.ip,
            });
        }
        res.json({
            message: 'If an active account matches that email address, password recovery instructions have been dispatched.',
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Valid email is required.' });
            return;
        }
        res.status(500).json({ error: 'RECOVERY_ERROR', message: 'Unable to process recovery request.' });
    }
});
exports.authRouter.post('/reset-password', recoveryRateLimiter, async (req, res) => {
    try {
        const { token, newPassword } = ResetPasswordSchema.parse(req.body);
        const tokenHash = (0, totp_1.hashToken)(token.trim());
        const resetRecord = await db_1.prisma.passwordResetToken.findUnique({
            where: { tokenHash },
            include: { user: true },
        });
        if (!resetRecord ||
            resetRecord.usedAt !== null ||
            resetRecord.expiresAt <= new Date() ||
            !resetRecord.user.isActive) {
            res.status(400).json({
                error: 'INVALID_OR_EXPIRED_TOKEN',
                message: 'Password reset token is invalid or has expired.',
            });
            return;
        }
        const newHash = await bcryptjs_1.default.hash(newPassword, 12);
        const now = new Date();
        await db_1.prisma.$transaction([
            db_1.prisma.passwordResetToken.update({
                where: { id: resetRecord.id },
                data: { usedAt: now },
            }),
            db_1.prisma.user.update({
                where: { id: resetRecord.userId },
                data: {
                    passwordHash: newHash,
                    passwordChangedAt: now,
                    failedLoginAttempts: 0,
                    lockedUntil: null,
                },
            }),
            db_1.prisma.session.updateMany({
                where: { userId: resetRecord.userId, revokedAt: null },
                data: { revokedAt: now, revokeReason: 'PASSWORD_RESET' },
            }),
        ]);
        await (0, audit_1.logActivity)({
            userId: resetRecord.userId,
            userName: resetRecord.user.fullName,
            action: 'PASSWORD_RESET_COMPLETED',
            entity: 'User',
            entityId: resetRecord.userId,
            details: `Password reset completed and all sessions revoked for ${resetRecord.user.email}`,
            ipAddress: req.ip,
        });
        res.json({ message: 'Password has been reset. Please sign in with your new credentials.' });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Invalid password reset payload.',
            });
            return;
        }
        res.status(500).json({ error: 'RESET_ERROR', message: 'Failed to reset password.' });
    }
});
// ─── 7. Administrator-Controlled User Invitations ────────────────────────────
exports.authRouter.post('/invitations', auth_1.authenticateToken, (0, auth_1.requirePermission)('MANAGE_USERS'), async (req, res) => {
    try {
        const data = InvitationCreateSchema.parse(req.body);
        const normalizedEmail = data.email.trim().toLowerCase();
        // Only SUPER_ADMIN may invite another SUPER_ADMIN
        if (data.role === client_1.Role.SUPER_ADMIN && req.user.role !== client_1.Role.SUPER_ADMIN) {
            res.status(403).json({
                error: 'FORBIDDEN',
                message: 'Only a SUPER_ADMIN can issue SUPER_ADMIN invitations.',
            });
            return;
        }
        const existingUser = await db_1.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existingUser) {
            res.status(409).json({
                error: 'EMAIL_EXISTS',
                message: 'An active or deactivated user account already exists for this email.',
            });
            return;
        }
        const rawInviteToken = crypto_1.default.randomBytes(32).toString('hex');
        const tokenHash = (0, totp_1.hashToken)(rawInviteToken);
        const expiresAt = new Date(Date.now() + data.expiresInHours * 60 * 60 * 1000);
        const invitation = await db_1.prisma.$transaction(async (tx) => {
            // Revoke any previous pending invitations for the same email
            await tx.userInvitation.updateMany({
                where: { email: normalizedEmail, acceptedAt: null, revokedAt: null },
                data: { revokedAt: new Date() },
            });
            const created = await tx.userInvitation.create({
                data: {
                    email: normalizedEmail,
                    fullName: data.fullName.trim(),
                    role: data.role,
                    departmentId: data.departmentId || null,
                    designation: data.designation || null,
                    facilityCode: data.facilityCode || null,
                    businessUnit: data.businessUnit || null,
                    tokenHash,
                    invitedById: req.user.id,
                    expiresAt,
                },
            });
            await (0, authorization_1.recordPermissionAudit)({
                actorId: req.user.id,
                actorEmail: req.user.email,
                targetEmail: normalizedEmail,
                action: 'INVITATION_ISSUED',
                newRole: data.role,
                newScopes: {
                    departmentId: data.departmentId || null,
                    facilityCode: data.facilityCode || null,
                    businessUnit: data.businessUnit || null,
                },
                reason: `Invited ${data.fullName} as ${data.role}`,
                ipAddress: req.ip,
            }, tx);
            await tx.emailLog.create({
                data: {
                    recipient: normalizedEmail,
                    sender: 'admin@apexprecision.internal',
                    subject: `Invitation to Apex Precision ERP (${data.role})`,
                    messagePreview: `You have been invited by ${req.user.fullName} to join Apex Precision ERP with role ${data.role}. Expires ${expiresAt.toISOString()}.`,
                    category: 'USER_INVITATION',
                    status: 'SIMULATED',
                    providerResponse: 'SIMULATED: One-time invitation token generated.',
                },
            });
            return created;
        });
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'CREATE_INVITATION',
            entity: 'UserInvitation',
            entityId: invitation.id,
            details: `Issued ${invitation.role} invitation to ${invitation.email}`,
            ipAddress: req.ip,
        });
        res.status(201).json({
            invitation: {
                id: invitation.id,
                email: invitation.email,
                fullName: invitation.fullName,
                role: invitation.role,
                expiresAt: invitation.expiresAt,
            },
            invitationToken: rawInviteToken,
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Invalid invitation payload.',
                details: err.errors,
            });
            return;
        }
        res.status(500).json({ error: 'INVITATION_CREATE_ERROR', message: 'Failed to create invitation.' });
    }
});
exports.authRouter.get('/invitations', auth_1.authenticateToken, (0, auth_1.requirePermission)('MANAGE_USERS'), async (_req, res) => {
    try {
        const list = await db_1.prisma.userInvitation.findMany({
            select: {
                id: true,
                email: true,
                fullName: true,
                role: true,
                designation: true,
                facilityCode: true,
                businessUnit: true,
                expiresAt: true,
                acceptedAt: true,
                revokedAt: true,
                createdAt: true,
                department: { select: { id: true, name: true } },
                invitedBy: { select: { id: true, fullName: true, email: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
        });
        const now = new Date();
        res.json(list.map((inv) => ({
            ...inv,
            status: inv.acceptedAt
                ? 'ACCEPTED'
                : inv.revokedAt
                    ? 'REVOKED'
                    : inv.expiresAt <= now
                        ? 'EXPIRED'
                        : 'PENDING',
        })));
    }
    catch {
        res.status(500).json({ error: 'INVITATIONS_FETCH_ERROR', message: 'Unable to fetch invitations.' });
    }
});
exports.authRouter.delete('/invitations/:id', auth_1.authenticateToken, (0, auth_1.requirePermission)('MANAGE_USERS'), async (req, res) => {
    try {
        const id = String(req.params.id);
        const inv = await db_1.prisma.userInvitation.findUnique({ where: { id } });
        if (!inv) {
            res.status(404).json({ error: 'NOT_FOUND', message: 'Invitation not found.' });
            return;
        }
        if (inv.acceptedAt) {
            res.status(400).json({ error: 'ALREADY_ACCEPTED', message: 'Invitation was already accepted.' });
            return;
        }
        await db_1.prisma.userInvitation.update({
            where: { id },
            data: { revokedAt: new Date() },
        });
        await (0, authorization_1.recordPermissionAudit)({
            actorId: req.user.id,
            actorEmail: req.user.email,
            targetEmail: inv.email,
            action: 'INVITATION_REVOKED',
            previousRole: inv.role,
            reason: 'Invitation revoked by administrator',
            ipAddress: req.ip,
        });
        res.json({ message: 'Invitation revoked.' });
    }
    catch {
        res.status(500).json({ error: 'INVITATION_REVOKE_ERROR', message: 'Failed to revoke invitation.' });
    }
});
exports.authRouter.post('/accept-invitation', recoveryRateLimiter, async (req, res) => {
    try {
        const data = AcceptInvitationSchema.parse(req.body);
        const tokenHash = (0, totp_1.hashToken)(data.token.trim());
        const invitation = await db_1.prisma.userInvitation.findUnique({
            where: { tokenHash },
        });
        if (!invitation ||
            invitation.revokedAt !== null ||
            invitation.acceptedAt !== null ||
            invitation.expiresAt <= new Date()) {
            res.status(400).json({
                error: 'INVALID_INVITATION',
                message: 'Invitation token is invalid, expired, or has already been used.',
            });
            return;
        }
        const existingUser = await db_1.prisma.user.findUnique({ where: { email: invitation.email } });
        if (existingUser) {
            res.status(409).json({
                error: 'EMAIL_EXISTS',
                message: 'An account for this email already exists.',
            });
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(data.password, 12);
        const createdUser = await db_1.prisma.$transaction(async (tx) => {
            let employeeId = null;
            if (invitation.departmentId) {
                const empCount = await tx.employee.count();
                const employeeCode = `EMP-${String(empCount + 1).padStart(3, '0')}`;
                const existingEmp = await tx.employee.findUnique({ where: { email: invitation.email } });
                if (existingEmp) {
                    employeeId = existingEmp.id;
                }
                else {
                    const emp = await tx.employee.create({
                        data: {
                            employeeCode,
                            name: invitation.fullName,
                            email: invitation.email,
                            phone: data.phone || '+00 00000 00000',
                            departmentId: invitation.departmentId,
                            designation: invitation.designation || 'Staff Member',
                            joiningDate: new Date(),
                        },
                    });
                    employeeId = emp.id;
                }
            }
            const user = await tx.user.create({
                data: {
                    email: invitation.email,
                    fullName: invitation.fullName,
                    passwordHash,
                    role: invitation.role,
                    isActive: true,
                    employeeId,
                    departmentScopeId: invitation.departmentId,
                    facilityCode: invitation.facilityCode,
                    businessUnit: invitation.businessUnit,
                    lastLoginAt: new Date(),
                },
            });
            await tx.userInvitation.update({
                where: { id: invitation.id },
                data: { acceptedAt: new Date() },
            });
            await (0, authorization_1.recordPermissionAudit)({
                actorId: invitation.invitedById,
                actorEmail: 'invitation-onboarding',
                targetUserId: user.id,
                targetEmail: user.email,
                action: 'INVITATION_ACCEPTED',
                newRole: user.role,
                newScopes: {
                    departmentScopeId: user.departmentScopeId,
                    facilityCode: user.facilityCode,
                    businessUnit: user.businessUnit,
                },
                reason: `Accepted invitation ${invitation.id}`,
                ipAddress: req.ip,
            }, tx);
            return user;
        });
        await (0, audit_1.logActivity)({
            userId: createdUser.id,
            userName: createdUser.fullName,
            action: 'ACCEPT_INVITATION',
            entity: 'User',
            entityId: createdUser.id,
            details: `Onboarded user ${createdUser.email} with role ${createdUser.role} via invitation`,
            ipAddress: req.ip,
        });
        const tokens = await issueSessionAndTokens({
            user: createdUser,
            rememberMe: false,
            req,
            res,
        });
        res.status(201).json({
            token: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            sessionId: tokens.sessionId,
            sessionExpiresIn: env_1.env.accessTokenTtl,
            user: {
                id: createdUser.id,
                email: createdUser.email,
                fullName: createdUser.fullName,
                role: createdUser.role,
                mfaEnabled: false,
                facilityCode: createdUser.facilityCode,
                departmentScopeId: createdUser.departmentScopeId,
                businessUnit: createdUser.businessUnit,
                permissions: (0, rbac_1.resolvePermissions)(createdUser.role),
            },
        });
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: err.errors[0]?.message || 'Invalid onboarding data.',
                details: err.errors,
            });
            return;
        }
        res.status(500).json({ error: 'ACCEPT_INVITATION_ERROR', message: 'Failed to accept invitation.' });
    }
});
// ─── 8. Current User Profile & Admin User/RBAC Management ────────────────────
exports.authRouter.get('/me', auth_1.authenticateToken, async (req, res) => {
    try {
        const user = await db_1.prisma.user.findUnique({
            where: { id: req.user.id },
            include: {
                employee: {
                    select: {
                        id: true,
                        employeeCode: true,
                        name: true,
                        designation: true,
                        department: { select: { name: true } },
                    },
                },
            },
        });
        if (!user) {
            res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User not found.' });
            return;
        }
        res.json({
            user: {
                id: user.id,
                email: user.email,
                fullName: user.fullName,
                role: user.role,
                mfaEnabled: user.mfaEnabled,
                lastLoginAt: user.lastLoginAt,
                facilityCode: user.facilityCode,
                departmentScopeId: user.departmentScopeId,
                businessUnit: user.businessUnit,
                permissions: (0, rbac_1.resolvePermissions)(user.role, user.customPermissions),
                employee: user.employee,
            },
        });
    }
    catch {
        res.status(500).json({ error: 'SERVER_ERROR', message: 'Unable to load user profile.' });
    }
});
exports.authRouter.get('/users', auth_1.authenticateToken, (0, auth_1.requirePermission)('VIEW_USERS'), async (_req, res) => {
    try {
        const users = await db_1.prisma.user.findMany({
            select: {
                id: true,
                email: true,
                fullName: true,
                role: true,
                isActive: true,
                mfaEnabled: true,
                lastLoginAt: true,
                failedLoginAttempts: true,
                lockedUntil: true,
                facilityCode: true,
                departmentScopeId: true,
                businessUnit: true,
                customPermissions: true,
                employee: {
                    select: {
                        id: true,
                        employeeCode: true,
                        name: true,
                        designation: true,
                    },
                },
            },
            orderBy: { fullName: 'asc' },
        });
        res.json(users);
    }
    catch {
        res.status(500).json({ error: 'SERVER_ERROR', message: 'Failed to retrieve users.' });
    }
});
exports.authRouter.post('/users', auth_1.authenticateToken, (0, auth_1.requireRole)([client_1.Role.SUPER_ADMIN]), async (req, res) => {
    try {
        const data = CreateUserSchema.parse(req.body);
        const normalizedEmail = data.email.trim().toLowerCase();
        const existing = await db_1.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existing) {
            res.status(409).json({ error: 'EMAIL_EXISTS', message: 'Email already registered.' });
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(data.password, 12);
        const created = await db_1.prisma.$transaction(async (tx) => {
            const user = await tx.user.create({
                data: {
                    email: normalizedEmail,
                    fullName: data.fullName.trim(),
                    passwordHash,
                    role: data.role,
                    isActive: true,
                    facilityCode: data.facilityCode || null,
                    departmentScopeId: data.departmentScopeId || null,
                    businessUnit: data.businessUnit || null,
                },
                select: {
                    id: true,
                    email: true,
                    fullName: true,
                    role: true,
                    isActive: true,
                    facilityCode: true,
                    departmentScopeId: true,
                    businessUnit: true,
                    createdAt: true,
                },
            });
            await (0, authorization_1.recordPermissionAudit)({
                actorId: req.user.id,
                actorEmail: req.user.email,
                targetUserId: user.id,
                targetEmail: user.email,
                action: 'USER_CREATED_DIRECT',
                newRole: user.role,
                newScopes: {
                    facilityCode: user.facilityCode,
                    departmentScopeId: user.departmentScopeId,
                    businessUnit: user.businessUnit,
                },
                reason: 'Direct administrator account provisioning',
                ipAddress: req.ip,
            }, tx);
            return user;
        });
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'CREATE_USER',
            entity: 'User',
            entityId: created.id,
            details: `Admin provisioned user ${created.email} with role ${created.role}`,
            ipAddress: req.ip,
        });
        res.status(201).json(created);
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res
                .status(400)
                .json({ error: 'VALIDATION_ERROR', message: err.errors[0]?.message, details: err.errors });
            return;
        }
        res.status(500).json({ error: 'USER_CREATE_ERROR', message: 'Failed to create user.' });
    }
});
exports.authRouter.patch('/users/:id/status', auth_1.authenticateToken, (0, auth_1.requireRole)([client_1.Role.SUPER_ADMIN]), async (req, res) => {
    try {
        const targetId = String(req.params.id);
        const { isActive, unlock, reason } = req.body;
        const target = await db_1.prisma.user.findUnique({ where: { id: targetId } });
        if (!target) {
            res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Target user not found.' });
            return;
        }
        if (typeof isActive === 'boolean' && !isActive && target.id === req.user.id) {
            res.status(400).json({
                error: 'SELF_DEACTIVATION_BLOCKED',
                message: 'Administrators cannot deactivate their own active account.',
            });
            return;
        }
        const updated = await db_1.prisma.$transaction(async (tx) => {
            const u = await tx.user.update({
                where: { id: targetId },
                data: {
                    ...(typeof isActive === 'boolean' ? { isActive } : {}),
                    ...(unlock ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
                },
                select: {
                    id: true,
                    email: true,
                    role: true,
                    isActive: true,
                    failedLoginAttempts: true,
                    lockedUntil: true,
                },
            });
            if (isActive === false) {
                await tx.session.updateMany({
                    where: { userId: targetId, revokedAt: null },
                    data: { revokedAt: new Date(), revokeReason: 'ACCOUNT_DEACTIVATED' },
                });
            }
            await (0, authorization_1.recordPermissionAudit)({
                actorId: req.user.id,
                actorEmail: req.user.email,
                targetUserId: u.id,
                targetEmail: u.email,
                action: isActive === false
                    ? 'USER_DEACTIVATED'
                    : isActive === true
                        ? 'USER_REACTIVATED'
                        : 'USER_UNLOCKED',
                previousRole: target.role,
                newRole: u.role,
                reason: reason || 'Account status updated by SUPER_ADMIN',
                ipAddress: req.ip,
            }, tx);
            return u;
        });
        res.json(updated);
    }
    catch {
        res.status(500).json({ error: 'USER_UPDATE_ERROR', message: 'Failed to update user status.' });
    }
});
exports.authRouter.patch('/users/:id/role', auth_1.authenticateToken, (0, auth_1.requireRole)([client_1.Role.SUPER_ADMIN]), async (req, res) => {
    try {
        const targetId = String(req.params.id);
        const data = UpdateUserRoleSchema.parse(req.body);
        const target = await db_1.prisma.user.findUnique({ where: { id: targetId } });
        if (!target) {
            res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Target user not found.' });
            return;
        }
        // Prevent removing the last active SUPER_ADMIN
        if (target.role === client_1.Role.SUPER_ADMIN && data.role !== client_1.Role.SUPER_ADMIN) {
            const superAdminCount = await db_1.prisma.user.count({
                where: { role: client_1.Role.SUPER_ADMIN, isActive: true },
            });
            if (superAdminCount <= 1) {
                res.status(400).json({
                    error: 'LAST_SUPER_ADMIN',
                    message: 'Cannot demote the last active SUPER_ADMIN account.',
                });
                return;
            }
        }
        const updated = await db_1.prisma.$transaction(async (tx) => {
            const u = await tx.user.update({
                where: { id: targetId },
                data: {
                    role: data.role,
                    ...(data.facilityCode !== undefined ? { facilityCode: data.facilityCode } : {}),
                    ...(data.departmentScopeId !== undefined
                        ? { departmentScopeId: data.departmentScopeId }
                        : {}),
                    ...(data.businessUnit !== undefined ? { businessUnit: data.businessUnit } : {}),
                    ...(data.customPermissions !== undefined
                        ? { customPermissions: data.customPermissions }
                        : {}),
                },
                select: {
                    id: true,
                    email: true,
                    fullName: true,
                    role: true,
                    facilityCode: true,
                    departmentScopeId: true,
                    businessUnit: true,
                    customPermissions: true,
                },
            });
            // Revoke active sessions when role changes so new permissions take effect cleanly
            if (target.role !== data.role && targetId !== req.user.id) {
                await tx.session.updateMany({
                    where: { userId: targetId, revokedAt: null },
                    data: { revokedAt: new Date(), revokeReason: 'ROLE_UPDATED' },
                });
            }
            await (0, authorization_1.recordPermissionAudit)({
                actorId: req.user.id,
                actorEmail: req.user.email,
                targetUserId: u.id,
                targetEmail: u.email,
                action: 'ROLE_OR_SCOPE_UPDATED',
                previousRole: target.role,
                newRole: u.role,
                previousScopes: {
                    facilityCode: target.facilityCode,
                    departmentScopeId: target.departmentScopeId,
                    businessUnit: target.businessUnit,
                    customPermissions: target.customPermissions,
                },
                newScopes: {
                    facilityCode: u.facilityCode,
                    departmentScopeId: u.departmentScopeId,
                    businessUnit: u.businessUnit,
                    customPermissions: u.customPermissions,
                },
                reason: data.reason,
                ipAddress: req.ip,
            }, tx);
            return u;
        });
        await (0, audit_1.logActivity)({
            userId: req.user.id,
            userName: req.user.fullName,
            action: 'UPDATE_USER_ROLE',
            entity: 'User',
            entityId: updated.id,
            details: `Updated ${updated.email} role from ${target.role} to ${updated.role} (${data.reason})`,
            ipAddress: req.ip,
        });
        res.json(updated);
    }
    catch (err) {
        if (err instanceof zod_1.z.ZodError) {
            res
                .status(400)
                .json({ error: 'VALIDATION_ERROR', message: err.errors[0]?.message, details: err.errors });
            return;
        }
        res.status(500).json({ error: 'ROLE_UPDATE_ERROR', message: 'Failed to update role.' });
    }
});
exports.authRouter.get('/permission-audits', auth_1.authenticateToken, (0, auth_1.requirePermission)('MANAGE_USERS'), async (_req, res) => {
    try {
        const audits = await db_1.prisma.permissionAuditLog.findMany({
            orderBy: { createdAt: 'desc' },
            take: 100,
        });
        res.json(audits);
    }
    catch {
        res
            .status(500)
            .json({ error: 'PERMISSION_AUDIT_ERROR', message: 'Failed to load permission audit logs.' });
    }
});
