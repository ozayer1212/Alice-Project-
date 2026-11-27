import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { z } from 'zod';
import { decryptAES256, encryptAES256, generateToken, sha256Hex } from './crypto.ts';
import { db } from './db.ts';

const DEFAULT_OWNER_EMAIL = 'ozayerazimi3@gmail.com';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

interface LoginAttemptRecord {
  count: number;
  lockedUntil: number;
}

const loginAttempts = new Map<string, LoginAttemptRecord>();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const rec = loginAttempts.get(ip);
  if (!rec) return { allowed: true, retryAfterSec: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000) };
  }
  if (rec.lockedUntil !== 0 && rec.lockedUntil <= now) {
    loginAttempts.delete(ip);
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const current = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  const nextCount = current.count + 1;
  if (nextCount >= 5) {
    loginAttempts.set(ip, { count: nextCount, lockedUntil: now + 5 * 60 * 1000 });
  } else {
    loginAttempts.set(ip, { count: nextCount, lockedUntil: 0 });
  }
}

function clearFailedLogin(ip: string): void {
  loginAttempts.delete(ip);
}

interface OwnerRow {
  id: number;
  email: string;
  display_name: string;
  password_hash: string;
  totp_secret_enc: string | null;
  totp_enabled: number;
  created_at: string;
}

export function getOwnerAccount(): OwnerRow | undefined {
  return db.prepare('SELECT * FROM owner_account WHERE id = 1').get() as OwnerRow | undefined;
}

export function getEnvPasscode(): string {
  return (process.env.OWNER_PASSCODE || '').trim();
}

export function getOwnerEmail(): string {
  const envEmail = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (envEmail) return envEmail;
  const row = getOwnerAccount();
  return row ? row.email.toLowerCase() : DEFAULT_OWNER_EMAIL;
}

export interface AuthenticatedRequest extends Request {
  sessionId?: string;
  ownerEmail?: string;
}

export function verifySessionToken(token: string): { sessionId: string; ownerEmail: string } | null {
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const now = new Date().toISOString();
  const session = db
    .prepare(
      'SELECT id, expires_at, revoked FROM sessions WHERE token_hash = ? LIMIT 1',
    )
    .get(tokenHash) as { id: string; expires_at: string; revoked: number } | undefined;

  if (!session || session.revoked === 1 || session.expires_at < now) {
    return null;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, session.id);
  return { sessionId: session.id, ownerEmail: getOwnerEmail() };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.sessionId = verified.sessionId;
  req.ownerEmail = verified.ownerEmail;
  next();
}

function createSession(req: Request): { token: string; sessionId: string; expiresAt: string } {
  const token = generateToken(32);
  const tokenHash = sha256Hex(token);
  const sessionId = `sess-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const ua = String(req.headers['user-agent'] || 'Unknown Device').slice(0, 140);
  const ip = getClientIp(req);

  db.prepare(
    'INSERT INTO sessions (id, token_hash, device_label, ip_address, created_at, last_seen_at, expires_at, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
  ).run(sessionId, tokenHash, ua, ip, now, now, expiresAt);

  return { token, sessionId, expiresAt };
}

export function getAuthStatusHandler(_req: Request, res: Response): void {
  const owner = getOwnerAccount();
  const hasEnvPasscode = getEnvPasscode().length > 0;
  res.json({
    claimed: Boolean(owner) || hasEnvPasscode,
    hasEnvPasscode,
    ownerEmail: getOwnerEmail(),
    displayName: owner?.display_name || 'Ozayer Jan',
    totpEnabled: Boolean(owner?.totp_enabled),
  });
}

const claimSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(2).max(60).optional(),
  password: z.string().min(8).max(128),
});

export async function claimOwnerHandler(req: Request, res: Response): Promise<void> {
  if (getOwnerAccount() || getEnvPasscode().length > 0) {
    res.status(403).json({ error: 'Owner account is already claimed. Public registration is disabled.' });
    return;
  }

  const parsed = claimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and a password of at least 8 characters.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const displayName = (parsed.data.displayName || 'Ozayer Jan').trim();
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const now = new Date().toISOString();

  try {
    db.prepare(
      'INSERT INTO owner_account (id, email, display_name, password_hash, totp_secret_enc, totp_enabled, created_at) VALUES (1, ?, ?, ?, NULL, 0, ?)',
    ).run(normalizedEmail, displayName, passwordHash, now);
  } catch {
    res.status(403).json({ error: 'Owner account already exists.' });
    return;
  }

  const session = createSession(req);
  res.json({
    token: session.token,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    owner: {
      email: normalizedEmail,
      displayName,
      totpEnabled: false,
    },
  });
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
  totpCode: z.string().optional(),
  otpCode: z.string().optional(),
});

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${limit.retryAfterSec}s.`,
      retryAfterSec: limit.retryAfterSec,
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }

  const owner = getOwnerAccount();
  const envPass = getEnvPasscode();
  const expectedEmail = getOwnerEmail();

  if (!owner && !envPass) {
    res.status(400).json({ error: 'Owner account has not been claimed yet.' });
    return;
  }

  const inputEmail = parsed.data.email.trim().toLowerCase();
  if (inputEmail !== expectedEmail) {
    recordFailedLogin(ip);
    res.status(401).json({ error: 'Only the owner account is permitted to sign in.' });
    return;
  }

  let passwordValid = false;
  if (envPass) {
    const a = Buffer.from(parsed.data.password);
    const b = Buffer.from(envPass);
    passwordValid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (owner) {
    passwordValid = await bcrypt.compare(parsed.data.password, owner.password_hash);
  }

  if (!passwordValid) {
    recordFailedLogin(ip);
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (owner?.totp_enabled === 1 && owner.totp_secret_enc) {
    const secretBase32 = decryptAES256(owner.totp_secret_enc);
    if (secretBase32) {
      const code = (parsed.data.totpCode || '').trim();
      if (!code) {
        res.status(200).json({ requires2FA: true });
        return;
      }
      const totp = new OTPAuth.TOTP({
        issuer: 'ALICE NEXUS',
        label: expectedEmail,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
        secret: OTPAuth.Secret.fromBase32(secretBase32),
      });
      const delta = totp.validate({ token: code, window: 1 });
      if (delta === null) {
        recordFailedLogin(ip);
        res.status(401).json({ error: 'Invalid 2FA authenticator code.', requires2FA: true });
        return;
      }
    }
  }

  if (parsed.data.otpCode) {
    const otpHash = sha256Hex(parsed.data.otpCode.trim());
    const now = new Date().toISOString();
    const otpRow = db
      .prepare(
        'SELECT id FROM otp_codes WHERE email = ? AND code_hash = ? AND used = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(expectedEmail, otpHash, now) as { id: string } | undefined;
    if (!otpRow) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid or expired Email OTP code.' });
      return;
    }
    db.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').run(otpRow.id);
  }

  clearFailedLogin(ip);
  const session = createSession(req);
  res.json({
    token: session.token,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    owner: {
      email: expectedEmail,
      displayName: owner?.display_name || 'Ozayer Jan',
      totpEnabled: Boolean(owner?.totp_enabled),
    },
  });
}

export function requestOtpHandler(req: Request, res: Response): void {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const expectedEmail = getOwnerEmail();
  if (email !== expectedEmail) {
    res.status(403).json({ error: 'OTP verification is restricted to the owner email.' });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare(
    'INSERT INTO otp_codes (id, email, code_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)',
  ).run(`otp-${crypto.randomUUID()}`, expectedEmail, sha256Hex(code), expiresAt, now);

  // In standalone Termux / preview without SMTP configured, return preview delivery info securely
  // only when SMTP_HOST is absent so the owner can complete email OTP verification locally.
  const hasSmtp = Boolean(process.env.SMTP_HOST);
  if (!hasSmtp) {
    console.log(`[ALICE NEXUS OTP] Verification code for ${expectedEmail}: ${code}`);
    res.json({
      ok: true,
      delivery: 'local_preview',
      previewCode: code,
      expiresAt,
    });
    return;
  }

  res.json({ ok: true, delivery: 'email', expiresAt });
}

export function listSessionsHandler(req: AuthenticatedRequest, res: Response): void {
  const now = new Date().toISOString();
  const rows = db
    .prepare(
      'SELECT id, device_label, ip_address, created_at, last_seen_at, expires_at FROM sessions WHERE revoked = 0 AND expires_at > ? ORDER BY last_seen_at DESC',
    )
    .all(now) as Array<{
    id: string;
    device_label: string;
    ip_address: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
  }>;

  res.json({
    sessions: rows.map((r) => ({
      ...r,
      isCurrent: r.id === req.sessionId,
    })),
  });
}

export function revokeSessionHandler(req: AuthenticatedRequest, res: Response): void {
  const targetId = String(req.params.id || '');
  db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(targetId);
  res.json({ ok: true });
}

export function logoutOtherSessionsHandler(req: AuthenticatedRequest, res: Response): void {
  db.prepare('UPDATE sessions SET revoked = 1 WHERE id != ?').run(req.sessionId || '');
  res.json({ ok: true });
}

export function logoutHandler(req: AuthenticatedRequest, res: Response): void {
  if (req.sessionId) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(req.sessionId);
  }
  res.json({ ok: true });
}

export async function setup2faHandler(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const owner = getOwnerAccount();
  if (!owner) {
    res.status(400).json({ error: 'Claim the owner account first to configure 2FA.' });
    return;
  }

  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'ALICE NEXUS',
    label: owner.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const encSecret = encryptAES256(secret.base32);
  db.prepare('UPDATE owner_account SET totp_secret_enc = ? WHERE id = 1').run(encSecret);

  const uri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(uri);
  res.json({ qrDataUrl, manualSecret: secret.base32 });
}

export function enable2faHandler(req: AuthenticatedRequest, res: Response): void {
  const code = String(req.body?.code || '').trim();
  const owner = getOwnerAccount();
  if (!owner?.totp_secret_enc) {
    res.status(400).json({ error: 'Generate a 2FA secret first.' });
    return;
  }
  const secretBase32 = decryptAES256(owner.totp_secret_enc);
  if (!secretBase32) {
    res.status(400).json({ error: '2FA secret could not be decrypted. Re-generate QR setup.' });
    return;
  }

  const totp = new OTPAuth.TOTP({
    issuer: 'ALICE NEXUS',
    label: owner.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: code, window: 1 });
  if (delta === null) {
    res.status(400).json({ error: 'Verification code is invalid.' });
    return;
  }

  db.prepare('UPDATE owner_account SET totp_enabled = 1 WHERE id = 1').run();
  res.json({ ok: true, totpEnabled: true });
}

export function disable2faHandler(_req: AuthenticatedRequest, res: Response): void {
  db.prepare('UPDATE owner_account SET totp_enabled = 0, totp_secret_enc = NULL WHERE id = 1').run();
  res.json({ ok: true, totpEnabled: false });
}

export async function changePasswordHandler(req: AuthenticatedRequest, res: Response): Promise<void> {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const owner = getOwnerAccount();
  if (!owner) {
    res.status(400).json({ error: 'Owner account is managed by OWNER_PASSCODE env var.' });
    return;
  }
  const ok = await bcrypt.compare(currentPassword, owner.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  const newHash = await bcrypt.hash(newPassword, 12);
  db.prepare('UPDATE owner_account SET password_hash = ? WHERE id = 1').run(newHash);
  res.json({ ok: true });
}
