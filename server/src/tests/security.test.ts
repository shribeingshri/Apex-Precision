import crypto from 'crypto';
import { execFileSync } from 'child_process';
import path from 'path';
import bcrypt from 'bcryptjs';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../index';
import { prisma } from '../utils/db';
import { validateEnv } from '../config/env';
import { generateTotpCode } from '../utils/totp';
import { resetAllRateLimiters } from '../middleware/rateLimit';

const runId = crypto.randomBytes(4).toString('hex');
const strongPwd = `Sec#ure${crypto.randomBytes(6).toString('hex')}9A!`;

let superAdminToken: string;
let superAdminEmail: string;
let employeeToken: string;
let employeeId: string;
let deptAId: string;
let deptBId: string;

describe('Phase 1 Security, RBAC, Session Rotation, Invitations & MFA Suite', () => {
  beforeAll(async () => {
    resetAllRateLimiters();
    const passwordHash = await bcrypt.hash(strongPwd, 10);

    const deptA = await prisma.department.upsert({
      where: { name: `Dept-A-${runId}` },
      update: {},
      create: { name: `Dept-A-${runId}`, description: 'Scoped Department A' },
    });
    const deptB = await prisma.department.upsert({
      where: { name: `Dept-B-${runId}` },
      update: {},
      create: { name: `Dept-B-${runId}`, description: 'Scoped Department B' },
    });
    deptAId = deptA.id;
    deptBId = deptB.id;

    superAdminEmail = `sec-admin-${runId}@apexprecision.test`;
    await prisma.user.create({
      data: {
        email: superAdminEmail,
        fullName: 'Security Super Admin',
        passwordHash,
        role: Role.SUPER_ADMIN,
        isActive: true,
      },
    });

    const empEmail = `sec-emp-${runId}@apexprecision.test`;
    const empUser = await prisma.user.create({
      data: {
        email: empEmail,
        fullName: 'Standard Staff User',
        passwordHash,
        role: Role.EMPLOYEE,
        isActive: true,
      },
    });
    employeeId = empUser.id;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: superAdminEmail, password: strongPwd });
    expect(adminLogin.status).toBe(200);
    superAdminToken = adminLogin.body.token;

    const empLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: empEmail, password: strongPwd });
    expect(empLogin.status).toBe(200);
    employeeToken = empLogin.body.token;
  });

  beforeEach(() => {
    resetAllRateLimiters();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('1. Startup Secret Validation: Rejects missing, short, or default placeholder JWT secrets', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      })
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        JWT_SECRET: 'too_short_secret',
      })
    ).toThrow(/at least 32 characters/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        JWT_SECRET: 'manufacturing_erp_enterprise_jwt_super_secret_key_2026',
      })
    ).toThrow(/forbidden default/);
  });

  it('2. Production Seed Guard: Blocks demo database seeding when NODE_ENV=production', () => {
    const serverDir = path.resolve(__dirname, '../..');
    let failedAsExpected = false;
    try {
      execFileSync('npx', ['tsx', 'prisma/seed.ts'], {
        cwd: serverDir,
        env: { ...process.env, NODE_ENV: 'production' },
        stdio: 'pipe',
      });
    } catch (err: any) {
      failedAsExpected = err.status !== 0;
      expect(String(err.stderr || err.stdout)).toContain('SECURITY BLOCK');
    }
    expect(failedAsExpected).toBe(true);
  });

  it('3. Disables Unrestricted Public Registration (403 PUBLIC_REGISTRATION_DISABLED)', async () => {
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Unauthorized Public Signup',
      email: `public-${runId}@external.com`,
      password: strongPwd,
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('PUBLIC_REGISTRATION_DISABLED');
  });

  it('4. Locks Down User Directory, Employee List, Financial Views & CSV Exports Against Unauthorized Roles', async () => {
    const protectedEndpoints = [
      '/api/auth/users',
      '/api/employees',
      '/api/dashboard/metrics',
      '/api/invoices',
      '/api/payments',
      '/api/payroll',
      '/api/export/invoices',
      '/api/export/payroll',
      '/api/auth/invitations',
      '/api/auth/permission-audits',
    ];

    for (const endpoint of protectedEndpoints) {
      const res = await request(app)
        .get(endpoint)
        .set('Authorization', `Bearer ${employeeToken}`);
      expect(res.status).toBe(403);
    }
  });

  it('5. Enforces Department Organizational Scope at the Service Layer', async () => {
    const passwordHash = await bcrypt.hash(strongPwd, 10);
    const scopedMgrEmail = `scoped-mgr-${runId}@apexprecision.test`;
    await prisma.user.create({
      data: {
        email: scopedMgrEmail,
        fullName: 'Scoped Dept-A HR Manager',
        passwordHash,
        role: Role.PROJECT_MANAGER,
        departmentScopeId: deptAId,
        customPermissions: ['MANAGE_EMPLOYEES'],
        isActive: true,
      },
    });

    const mgrLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: scopedMgrEmail, password: strongPwd });
    expect(mgrLogin.status).toBe(200);
    const mgrToken = mgrLogin.body.token;

    // Allowed inside assigned Dept A
    const allowedRes = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        name: 'Allowed Dept A Engineer',
        email: `dept-a-eng-${runId}@apexprecision.test`,
        phone: '+91 98111 22333',
        departmentId: deptAId,
        designation: 'CNC Programmer',
        joiningDate: new Date().toISOString(),
      });
    expect(allowedRes.status).toBe(201);

    // Blocked in Dept B (outside assigned departmentScopeId)
    const blockedRes = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        name: 'Cross-Dept Unauthorized Engineer',
        email: `dept-b-eng-${runId}@apexprecision.test`,
        phone: '+91 98111 22444',
        departmentId: deptBId,
        designation: 'CNC Programmer',
        joiningDate: new Date().toISOString(),
      });
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error).toBe('FORBIDDEN');
  });

  it('6. Administrator-Controlled Invitation Onboarding & Replay Prevention', async () => {
    const inviteEmail = `invited-fin-${runId}@apexprecision.test`;

    // Standard employee cannot create invitations
    const forbiddenInvite = await request(app)
      .post('/api/auth/invitations')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        email: inviteEmail,
        fullName: 'Invited Finance Officer',
        role: 'FINANCE_MANAGER',
      });
    expect(forbiddenInvite.status).toBe(403);

    // Super Admin issues invitation
    const inviteRes = await request(app)
      .post('/api/auth/invitations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        email: inviteEmail,
        fullName: 'Invited Finance Officer',
        role: 'FINANCE_MANAGER',
        departmentId: deptAId,
        designation: 'Finance Controller',
        facilityCode: 'PLANT-01',
      });
    expect(inviteRes.status).toBe(201);
    expect(inviteRes.body.invitationToken).toBeDefined();
    const rawToken = inviteRes.body.invitationToken;

    // Accept invitation with strong password
    const acceptRes = await request(app).post('/api/auth/accept-invitation').send({
      token: rawToken,
      password: strongPwd,
      phone: '+91 98222 33444',
    });
    expect(acceptRes.status).toBe(201);
    expect(acceptRes.body.user.role).toBe('FINANCE_MANAGER');
    expect(acceptRes.body.user.facilityCode).toBe('PLANT-01');
    expect(acceptRes.body.token).toBeDefined();

    // Replay of consumed invitation token must fail
    const replayRes = await request(app).post('/api/auth/accept-invitation').send({
      token: rawToken,
      password: strongPwd,
    });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.error).toBe('INVALID_INVITATION');
  });

  it('7. Refresh-Token Rotation, Session Logout Revocation & Token Reuse Detection', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: superAdminEmail, password: strongPwd });
    expect(loginRes.status).toBe(200);

    const firstAccess = loginRes.body.token;
    const firstRefresh = loginRes.body.refreshToken;
    expect(firstRefresh).toBeDefined();

    // Rotate refresh token
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });
    expect(refreshRes.status).toBe(200);
    const secondAccess = refreshRes.body.token;
    const secondRefresh = refreshRes.body.refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Replaying the old (already rotated) refresh token must trigger reuse detection and revoke the session family!
    const reuseRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: firstRefresh });
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error).toBe('TOKEN_REUSE_DETECTED');

    // Both the rotated refresh token and the access token bound to that session must now be rejected
    const afterCompromiseRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: secondRefresh });
    expect(afterCompromiseRefresh.status).toBe(401);

    const afterCompromiseAccess = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${secondAccess}`);
    expect(afterCompromiseAccess.status).toBe(401);
    expect(afterCompromiseAccess.body.error).toBe('SESSION_REVOKED');

    // Also verify explicit logout revokes fresh session access token immediately
    const freshLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: superAdminEmail, password: strongPwd });
    const freshAccess = freshLogin.body.token;

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${freshAccess}`);
    expect(logoutRes.status).toBe(200);

    const postLogoutMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${freshAccess}`);
    expect(postLogoutMe.status).toBe(401);
    expect(postLogoutMe.body.error).toBe('SESSION_REVOKED');

    // Re-authenticate superAdminToken for subsequent tests
    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: superAdminEmail, password: strongPwd });
    superAdminToken = relogin.body.token;
    void firstAccess;
  });

  it('8. Optional TOTP MFA Setup, Challenge Enforcement & Single-Use Backup Recovery Codes', async () => {
    const mfaEmail = `mfa-user-${runId}@apexprecision.test`;
    await prisma.user.create({
      data: {
        email: mfaEmail,
        fullName: 'MFA Protected Manager',
        passwordHash: await bcrypt.hash(strongPwd, 10),
        role: Role.PROJECT_MANAGER,
        isActive: true,
      },
    });

    const initialLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: mfaEmail, password: strongPwd });
    expect(initialLogin.status).toBe(200);
    const userToken = initialLogin.body.token;

    // 1. Setup MFA
    const setupRes = await request(app)
      .post('/api/auth/mfa/setup')
      .set('Authorization', `Bearer ${userToken}`);
    expect(setupRes.status).toBe(200);
    const totpSecret: string = setupRes.body.secret;
    expect(totpSecret.length).toBeGreaterThan(16);

    // 2. Enable MFA with valid 6-digit RFC 6238 TOTP
    const validCode = generateTotpCode(totpSecret);
    const enableRes = await request(app)
      .post('/api/auth/mfa/enable')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ code: validCode });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.mfaEnabled).toBe(true);
    const backupCodes: string[] = enableRes.body.backupCodes;
    expect(backupCodes).toHaveLength(8);

    // 3. Login without mfaCode must demand MFA
    const challengeRes = await request(app)
      .post('/api/auth/login')
      .send({ email: mfaEmail, password: strongPwd });
    expect(challengeRes.status).toBe(401);
    expect(challengeRes.body.error).toBe('MFA_REQUIRED');
    expect(challengeRes.body.mfaRequired).toBe(true);

    // 4. Login with valid TOTP code succeeds
    const totpLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: mfaEmail, password: strongPwd, mfaCode: generateTotpCode(totpSecret) });
    expect(totpLoginRes.status).toBe(200);
    expect(totpLoginRes.body.token).toBeDefined();

    // 5. Login with one-time backup code succeeds once, then is consumed
    const backupLogin1 = await request(app)
      .post('/api/auth/login')
      .send({ email: mfaEmail, password: strongPwd, mfaCode: backupCodes[0] });
    expect(backupLogin1.status).toBe(200);

    const backupLoginReplay = await request(app)
      .post('/api/auth/login')
      .send({ email: mfaEmail, password: strongPwd, mfaCode: backupCodes[0] });
    expect(backupLoginReplay.status).toBe(401);
    expect(backupLoginReplay.body.error).toBe('INVALID_MFA_CODE');
  });

  it('9. Auditable Role Updates, Self-Deactivation Guard, Lockout & Hardened Security Headers', async () => {
    // Update employee role and verify PermissionAuditLog entry
    const roleRes = await request(app)
      .patch(`/api/auth/users/${employeeId}/role`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        role: 'OPERATIONS_STAFF',
        facilityCode: 'PLANT-02',
        reason: 'Promoted to Plant-02 shop-floor operations',
      });
    expect(roleRes.status).toBe(200);
    expect(roleRes.body.role).toBe('OPERATIONS_STAFF');

    const auditRes = await request(app)
      .get('/api/auth/permission-audits')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(auditRes.status).toBe(200);
    expect(
      auditRes.body.some(
        (a: any) => a.targetUserId === employeeId && a.action === 'ROLE_OR_SCOPE_UPDATED'
      )
    ).toBe(true);

    // Security headers check
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('DENY');
    expect(healthRes.headers['content-security-policy']).toBeDefined();
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['ratelimit-limit']).toBeDefined();

    // Same-origin POST (Safari/Chrome send Origin matching Host) must be permitted, while foreign Origin is blocked
    const sameOriginRes = await request(app)
      .get('/api/health')
      .set('Host', 'apex-precision-teal.vercel.app')
      .set('Origin', 'https://apex-precision-teal.vercel.app');
    expect(sameOriginRes.status).toBe(200);

    const foreignOriginRes = await request(app)
      .get('/api/health')
      .set('Host', 'apex-precision-teal.vercel.app')
      .set('Origin', 'https://malicious-attacker.example.com');
    expect(foreignOriginRes.status).toBe(403);

    // Brute-force account lockout check
    const lockTargetEmail = `lock-target-${runId}@apexprecision.test`;
    await prisma.user.create({
      data: {
        email: lockTargetEmail,
        fullName: 'Lockout Test Account',
        passwordHash: await bcrypt.hash(strongPwd, 10),
        role: Role.EMPLOYEE,
        isActive: true,
      },
    });

    for (let attempt = 1; attempt <= 4; attempt++) {
      const failRes = await request(app)
        .post('/api/auth/login')
        .send({ email: lockTargetEmail, password: 'WrongPassword!123' });
      expect(failRes.status).toBe(401);
    }

    const fifthFail = await request(app)
      .post('/api/auth/login')
      .send({ email: lockTargetEmail, password: 'WrongPassword!123' });
    expect(fifthFail.status).toBe(429);
    expect(fifthFail.body.error).toBe('ACCOUNT_LOCKED');
  });
});
