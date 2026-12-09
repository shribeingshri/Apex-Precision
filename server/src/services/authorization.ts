import { Prisma, Role } from '@prisma/client';
import { prisma } from '../utils/db';
import { Permission, hasPermission } from '../utils/rbac';

export interface ScopedActor {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  employeeId?: string | null;
  facilityCode?: string | null;
  departmentScopeId?: string | null;
  businessUnit?: string | null;
  permissions?: Permission[];
  customPermissions?: string[] | null;
}

export class AuthorizationError extends Error {
  public readonly status = 403;
  public readonly code = 'FORBIDDEN';

  constructor(message: string) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

export function assertPermission(actor: ScopedActor | undefined, permission: Permission): void {
  if (!actor) {
    throw new AuthorizationError('Authentication context is required.');
  }
  const allowed = actor.permissions
    ? actor.permissions.includes(permission)
    : hasPermission(actor.role, permission, actor.customPermissions);

  if (!allowed) {
    throw new AuthorizationError(
      `Role ${actor.role} does not hold the required permission: ${permission}`
    );
  }
}

export function isGlobalScopeRole(role: Role): boolean {
  return role === Role.SUPER_ADMIN || role === Role.MANAGEMENT;
}

export function assertOrganizationalScope(
  actor: ScopedActor,
  target: {
    departmentId?: string | null;
    facilityCode?: string | null;
    businessUnit?: string | null;
  }
): void {
  if (isGlobalScopeRole(actor.role)) {
    return;
  }

  if (
    actor.departmentScopeId &&
    target.departmentId &&
    actor.departmentScopeId !== target.departmentId
  ) {
    throw new AuthorizationError(
      'Operation falls outside your assigned department authorization scope.'
    );
  }

  if (actor.facilityCode && target.facilityCode && actor.facilityCode !== target.facilityCode) {
    throw new AuthorizationError(
      `Operation falls outside your assigned facility scope (${actor.facilityCode}).`
    );
  }

  if (actor.businessUnit && target.businessUnit && actor.businessUnit !== target.businessUnit) {
    throw new AuthorizationError(
      `Operation falls outside your assigned business unit scope (${actor.businessUnit}).`
    );
  }
}

export async function recordPermissionAudit(
  params: {
    actorId?: string;
    actorEmail: string;
    targetUserId?: string;
    targetEmail: string;
    action: string;
    previousRole?: Role | null;
    newRole?: Role | null;
    previousScopes?: Record<string, unknown> | null;
    newScopes?: Record<string, unknown> | null;
    reason?: string;
    ipAddress?: string;
  },
  tx: Prisma.TransactionClient | typeof prisma = prisma
): Promise<void> {
  await tx.permissionAuditLog.create({
    data: {
      actorId: params.actorId || null,
      actorEmail: params.actorEmail,
      targetUserId: params.targetUserId || null,
      targetEmail: params.targetEmail,
      action: params.action,
      previousRole: params.previousRole ?? null,
      newRole: params.newRole ?? null,
      previousScopes: params.previousScopes ? JSON.stringify(params.previousScopes) : null,
      newScopes: params.newScopes ? JSON.stringify(params.newScopes) : null,
      reason: params.reason || null,
      ipAddress: params.ipAddress || null,
    },
  });
}
