import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { prisma } from '../utils/db';
import { env } from '../config/env';
import { Permission, resolvePermissions } from '../utils/rbac';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  sessionId?: string;
  employeeId?: string | null;
  facilityCode?: string | null;
  departmentScopeId?: string | null;
  businessUnit?: string | null;
  permissions: Permission[];
}

interface AccessTokenPayload {
  id: string;
  email: string;
  role: Role;
  sid?: string;
  type?: string;
  iat?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticateToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers['authorization'];
  const token =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication token required.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.accessTokenSecret) as AccessTokenPayload;
    if (decoded.type && decoded.type !== 'access') {
      res.status(401).json({ error: 'INVALID_TOKEN', message: 'Invalid token type.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        employeeId: true,
        passwordChangedAt: true,
        facilityCode: true,
        departmentScopeId: true,
        businessUnit: true,
        customPermissions: true,
      },
    });

    if (!user || !user.isActive) {
      res
        .status(403)
        .json({ error: 'FORBIDDEN', message: 'User account is inactive or not found.' });
      return;
    }

    // Reject tokens issued prior to a password change
    if (user.passwordChangedAt && decoded.iat) {
      const changedEpochSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (decoded.iat < changedEpochSeconds) {
        res.status(401).json({
          error: 'TOKEN_REVOKED',
          message: 'Session invalidated due to credential update. Please sign in again.',
        });
        return;
      }
    }

    // Verify backing session is still active when session-bound
    if (decoded.sid) {
      const session = await prisma.session.findUnique({
        where: { id: decoded.sid },
        select: { id: true, userId: true, revokedAt: true, expiresAt: true },
      });

      const allowServerlessEmbeddedFallback =
        !session && env.useEmbeddedDb && Boolean(process.env.VERCEL);

      if (
        !allowServerlessEmbeddedFallback &&
        (!session ||
          session.userId !== user.id ||
          session.revokedAt !== null ||
          session.expiresAt <= new Date())
      ) {
        res.status(401).json({
          error: 'SESSION_REVOKED',
          message: 'Session has expired or been revoked. Please authenticate again.',
        });
        return;
      }
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      sessionId: decoded.sid,
      employeeId: user.employeeId,
      facilityCode: user.facilityCode,
      departmentScopeId: user.departmentScopeId,
      businessUnit: user.businessUnit,
      permissions: resolvePermissions(user.role, user.customPermissions),
    };
    next();
  } catch {
    res
      .status(401)
      .json({ error: 'INVALID_TOKEN', message: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication required.' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: 'ACCESS_DENIED',
        message: `Action requires one of the following roles: ${roles.join(', ')}`,
      });
      return;
    }

    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication required.' });
      return;
    }

    if (!req.user.permissions.includes(permission)) {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: `Role ${req.user.role} lacks the required permission: ${permission}`,
      });
      return;
    }

    next();
  };
}
