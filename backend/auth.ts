import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../database/db.js';

export interface AuthUser {
  id: number;
  civilId: string;
  fullNameAr: string;
  fullNameEn: string;
  roleCode: 'patient' | 'doctor' | 'admin' | 'tech_supervisor';
  wilayat: string;
  isDemo: boolean;
  patientId?: number;
  doctorId?: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      sessionId?: string;
    }
  }
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashNewPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function logAudit(
  userId: number | null,
  roleCode: string | null,
  action: string,
  resource: string,
  outcome: 'success' | 'denied' | 'error',
  details: Record<string, unknown> = {}
): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO AuditLogs (user_id, role_code, action, resource, outcome, details_json) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(userId, roleCode, action, resource, outcome, JSON.stringify(details));
  } catch {
    // Non-fatal audit fallback
  }
}

export function createUserSession(userId: number, roleCode: string): { token: string; expiresAt: string } {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO Sessions (id, user_id, role_code, expires_at) VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, roleCode, expiresAt);
  return { token, expiresAt };
}

export function revokeSession(token: string): void {
  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM Sessions WHERE id = ?').run(tokenHash);
}

export function resolveUserFromToken(token: string): AuthUser | null {
  if (!token || token.length < 16) return null;
  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, u.id, u.civil_id, u.full_name_ar, u.full_name_en,
              r.code as role_code, u.wilayat, u.is_demo, u.is_active,
              p.id as patient_id, d.id as doctor_id
       FROM Sessions s
       JOIN Users u ON s.user_id = u.id
       JOIN Roles r ON u.role_id = r.id
       LEFT JOIN Patients p ON p.user_id = u.id
       LEFT JOIN Doctors d ON d.user_id = u.id
       WHERE s.id = ?`
    )
    .get(tokenHash) as
    | {
        session_id: string;
        expires_at: string;
        id: number;
        civil_id: string;
        full_name_ar: string;
        full_name_en: string;
        role_code: AuthUser['roleCode'];
        wilayat: string;
        is_demo: number;
        is_active: number;
        patient_id: number | null;
        doctor_id: number | null;
      }
    | undefined;

  if (!row || !row.is_active) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM Sessions WHERE id = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    civilId: row.civil_id,
    fullNameAr: row.full_name_ar,
    fullNameEn: row.full_name_en,
    roleCode: row.role_code,
    wilayat: row.wilayat,
    isDemo: row.is_demo === 1,
    patientId: row.patient_id ?? undefined,
    doctorId: row.doctor_id ?? undefined,
  };
}

export function attachOptionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const user = resolveUserFromToken(token);
    if (user) {
      req.authUser = user;
      req.sessionId = token;
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const user = resolveUserFromToken(token);
  if (!user) {
    res.status(401).json({
      error: 'Authentication required',
      error_ar: 'يلزم تسجيل الدخول للوصول إلى هذه الخدمة',
    });
    return;
  }
  req.authUser = user;
  req.sessionId = token;
  next();
}

export function requireRole(allowedRoles: AuthUser['roleCode'][]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required', error_ar: 'يلزم تسجيل الدخول' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.roleCode)) {
      logAudit(req.authUser.id, req.authUser.roleCode, 'UNAUTHORIZED_ACCESS', req.originalUrl, 'denied');
      res.status(403).json({
        error: 'Insufficient permissions for this role',
        error_ar: 'ليس لديك صلاحية للوصول إلى هذه اللوحة',
      });
      return;
    }
    next();
  };
}

// In-memory sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'local'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({
        error: 'Too many requests, please wait briefly.',
        error_ar: 'تم تجاوز حد الطلبات المسموح، يرجى الانتظار لحظات.',
      });
      return;
    }
    next();
  };
}

/**
 * Validates that Demo Mode never accepts real Omani Civil IDs.
 * Only allows the 4 demo IDs (00000001..00000004) for login or explicit synthetic SIM-* IDs for registration.
 */
export function isAllowedDemoRegistrationId(civilId: string): boolean {
  return /^SIM-[A-Z0-9]{4,10}$/i.test(civilId.trim());
}
