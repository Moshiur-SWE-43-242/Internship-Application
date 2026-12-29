'use strict';

const crypto = require('crypto');
const argon2 = require('argon2');
const OTPAuth = require('otpauth');
const { getCollection, getSettings } = require('./db');
const {
  sha256Hex,
  timingSafeEqualHex,
  encryptSecret,
  decryptSecret,
  randomTokenHex,
  generateSixDigitOtp,
  generateBackupCodes,
  hashIp,
} = require('./crypto');
const { parseCookies } = require('../middleware/csrf');
const logger = require('./logger');

const SESSION_COOKIE = 'msd_session';
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS) || 7 * 24 * 60 * 60 * 1000; // 7 days
const OTP_TTL_MS = Number(process.env.OTP_TTL_MS) || 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = Number(process.env.OTP_RESEND_COOLDOWN_MS) || 60 * 1000; // 60 seconds
const OTP_MAX_ATTEMPTS = Number(process.env.OTP_MAX_ATTEMPTS) || 5;
const LOGIN_MAX_FAILURES = 8;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

const ARGON2_OPTS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 1,
};

function hashToken(raw) {
  return sha256Hex(raw);
}

/**
 * Hashes new passwords using Argon2id.
 */
async function hashPassword(password) {
  return argon2.hash(String(password), ARGON2_OPTS);
}

/**
 * Verifies password supporting both Argon2id and legacy scrypt (`salt:hex`).
 * Returns { valid, needsRehash }.
 */
async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return { valid: false, needsRehash: false };

  if (storedHash.startsWith('$argon2')) {
    try {
      const valid = await argon2.verify(storedHash, String(password));
      const needsRehash = valid && argon2.needsRehash(storedHash, ARGON2_OPTS);
      return { valid, needsRehash };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy scrypt format: "<saltHex>:<derivedHex>"
  if (storedHash.includes(':')) {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return { valid: false, needsRehash: false };
    try {
      const derived = crypto.scryptSync(String(password), salt, 64);
      const storedBuf = Buffer.from(keyHex, 'hex');
      if (derived.length !== storedBuf.length) return { valid: false, needsRehash: false };
      const valid = crypto.timingSafeEqual(derived, storedBuf);
      return { valid, needsRehash: valid }; // Transparently upgrade to Argon2id on login
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  return { valid: false, needsRehash: false };
}

function buildSessionCookieHeader(rawToken, maxAgeSec) {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

function appendSetCookie(res, cookieValue) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) res.setHeader('Set-Cookie', [cookieValue]);
  else if (Array.isArray(prev)) res.setHeader('Set-Cookie', [...prev, cookieValue]);
  else res.setHeader('Set-Cookie', [String(prev), cookieValue]);
}

async function createSession(req, res, userId, { mfaVerified = false, replaceTokenRaw = null } = {}) {
  const sessions = getCollection('sessions');
  if (replaceTokenRaw) {
    await sessions.deleteOne({ tokenHash: hashToken(replaceTokenRaw) }).catch(() => {});
  }

  const now = Date.now();
  const rawToken = randomTokenHex(32);
  const tokenHash = hashToken(rawToken);
  const session = {
    _id: tokenHash,
    id: crypto.randomUUID(),
    tokenHash,
    userId,
    mfaVerified: Boolean(mfaVerified),
    userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 240),
    ipHash: hashIp(req?.ip || req?.socket?.remoteAddress || ''),
    createdAt: new Date(now).toISOString(),
    lastActiveAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_TTL_MS,
    expiresOn: new Date(now + SESSION_TTL_MS),
  };

  await sessions.insertOne(session);
  appendSetCookie(res, buildSessionCookieHeader(rawToken, Math.floor(SESSION_TTL_MS / 1000)));
  return session;
}

async function rotateSession(req, res, userId, { mfaVerified = false } = {}) {
  const cookies = parseCookies(req);
  return createSession(req, res, userId, {
    mfaVerified,
    replaceTokenRaw: cookies[SESSION_COOKIE] || null,
  });
}

async function clearSession(req, res) {
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (raw) {
    await getCollection('sessions').deleteOne({ tokenHash: hashToken(raw) });
  }
  appendSetCookie(res, buildSessionCookieHeader('', 0));
}

async function revokeAllUserSessions(userId, exceptTokenHash = null) {
  const filter = { userId };
  if (exceptTokenHash) filter.tokenHash = { $ne: exceptTokenHash };
  const result = await getCollection('sessions').deleteMany(filter);
  return result.deletedCount || 0;
}

async function revokeSessionById(sessionId) {
  const result = await getCollection('sessions').deleteOne({ id: sessionId });
  return result.deletedCount > 0;
}

/**
 * Atomic 5-minute OTP issuance. Invalidates all previous OTPs for the same email+purpose.
 */
async function issueOtp(email, purpose = 'email_verify') {
  const normalized = String(email || '').trim().toLowerCase();
  const code = generateSixDigitOtp();
  const now = Date.now();
  const otps = getCollection('otps');
  const id = `${normalized}:${purpose}`;

  await otps.replaceOne(
    { _id: id },
    {
      _id: id,
      email: normalized,
      purpose,
      codeHash: hashToken(code),
      attempts: 0,
      usedAt: null,
      createdAt: new Date(now).toISOString(),
      lastSentAt: now,
      expiresAt: now + OTP_TTL_MS,
      expiresOn: new Date(now + OTP_TTL_MS),
    },
    { upsert: true }
  );

  return code;
}

/**
 * Atomically verifies and consumes an OTP code — race-safe & replay-proof.
 * Increments attempts BEFORE comparing hash to prevent concurrent brute-force bypass.
 */
async function verifyAndConsumeOtp(email, purpose, incomingCode) {
  const normalized = String(email || '').trim().toLowerCase();
  const code = String(incomingCode || '').replace(/\D/g, '');
  if (code.length !== 6) {
    return { ok: false, status: 400, error: 'Please enter the exact 6-digit verification code.' };
  }

  const otps = getCollection('otps');
  const now = Date.now();
  const id = `${normalized}:${purpose}`;

  // Step 1: Atomic increment guard (prevents concurrent brute-force exceeding OTP_MAX_ATTEMPTS)
  const record = await otps.findOneAndUpdate(
    {
      _id: id,
      usedAt: null,
      expiresAt: { $gt: now },
      attempts: { $lt: OTP_MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' }
  );

  if (!record) {
    const existing = await otps.findOne({ _id: id });
    if (!existing || existing.usedAt) {
      return { ok: false, status: 400, error: 'No active verification code found. Please request a new code.' };
    }
    if (now > existing.expiresAt) {
      await otps.deleteOne({ _id: id });
      return { ok: false, status: 400, error: 'This verification code has expired. Please request a new code.' };
    }
    await otps.deleteOne({ _id: id });
    return { ok: false, status: 429, error: 'Too many incorrect attempts. Please request a new code.' };
  }

  const incomingHash = hashToken(code);
  const matched = timingSafeEqualHex(incomingHash, record.codeHash);

  if (!matched) {
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - record.attempts);
    if (remaining === 0) {
      await otps.deleteOne({ _id: id });
      return { ok: false, status: 429, error: 'Too many incorrect attempts. Please request a new code.' };
    }
    return { ok: false, status: 400, error: `Incorrect verification code. ${remaining} attempt(s) remaining.` };
  }

  // Step 2: Atomic single-use consumption (prevents OTP replay under concurrent requests)
  const consumed = await otps.findOneAndUpdate(
    { _id: id, usedAt: null, codeHash: incomingHash },
    { $set: { usedAt: new Date(now).toISOString() } },
    { returnDocument: 'after' }
  );
  if (!consumed) {
    return { ok: false, status: 400, error: 'This verification code has already been used.' };
  }
  await otps.deleteOne({ _id: id });

  return { ok: true };
}

// ---------------------------------------------------------------------------
// TOTP Multi-Factor Authentication (HR & Super Admin)
// ---------------------------------------------------------------------------
function generateMfaSetup(userEmail, issuer = 'M-Square Devs') {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer,
    label: userEmail,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  return {
    secretBase32: secret.base32,
    otpauthUrl: totp.toString(),
    backupCodes: generateBackupCodes(8),
  };
}

function verifyTotpCode(secretBase32, code) {
  const token = String(code || '').replace(/\D/g, '');
  if (token.length !== 6) return false;
  try {
    const totp = new OTPAuth.TOTP({
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secretBase32),
    });
    const delta = totp.validate({ token, window: 1 });
    return delta !== null;
  } catch {
    return false;
  }
}

function encryptMfaSecret(secretBase32, userId) {
  return encryptSecret(secretBase32, `mfa:${userId}`);
}

function decryptMfaSecret(envelope, userId) {
  return decryptSecret(envelope, `mfa:${userId}`);
}

function sanitizeUser(u, assignedRoleIds = null) {
  if (!u) return null;
  const out = {
    id: u.id,
    name: u.name,
    firstName: u.firstName || (u.name || '').split(/\s+/)[0] || 'User',
    email: u.email,
    role: u.role,
    verified: Boolean(u.verified),
    suspended: Boolean(u.suspended),
    suspendedReason: u.suspendedReason || '',
    mfaEnabled: Boolean(u.mfaEnabled),
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
  if (Array.isArray(assignedRoleIds)) out.assignedRoleIds = assignedRoleIds;
  return out;
}

async function getAssignedRoleIds(userId) {
  const docs = await getCollection('hrAssignments').find({ userId }, { projection: { roleId: 1, _id: 0 } }).toArray();
  return docs.map((d) => d.roleId);
}

function attachUser(req, _res, next) {
  (async () => {
    const cookies = parseCookies(req);
    const raw = cookies[SESSION_COOKIE];
    req.user = null;
    req.sessionDoc = null;
    req.assignedRoleIds = [];
    if (!raw) return;

    const tokenHash = hashToken(raw);
    const now = Date.now();
    const session = await getCollection('sessions').findOne({
      tokenHash,
      expiresAt: { $gt: now },
    });
    if (!session) return;

    const user = await getCollection('users').findOne({ id: session.userId });
    if (!user || user.suspended) {
      // Suspended users lose active sessions immediately
      await getCollection('sessions').deleteOne({ tokenHash }).catch(() => {});
      return;
    }

    req.user = user;
    req.sessionDoc = session;
    if (user.role === 'hr') {
      req.assignedRoleIds = await getAssignedRoleIds(user.id);
    }

    // Touch lastActiveAt infrequently (every > 2 mins) to avoid write amplification
    const lastActive = session.lastActiveAt ? Date.parse(session.lastActiveAt) : 0;
    if (now - lastActive > 120 * 1000) {
      getCollection('sessions').updateOne(
        { tokenHash },
        { $set: { lastActiveAt: new Date(now).toISOString() } }
      ).catch(() => {});
    }
  })().then(() => next(), (err) => {
    logger.error('Session attach failed', { error: err.message });
    next(err);
  });
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  next();
}

function mfaRequiredForPrivileged(settings = {}) {
  const envRequired = ['true', '1'].includes(String(process.env.MFA_REQUIRED_FOR_PRIVILEGED || '').toLowerCase());
  return envRequired || Boolean(settings.mfaRequiredForPrivileged);
}

function requireVerified(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please sign in and verify your email first.' });
  }
  if (!req.user.verified) {
    return res.status(403).json({ error: 'Please verify your email address with the 6-digit code first.' });
  }
  next();
}

function requireMfaIfNeeded(req, res, next) {
  if (!req.user || !['admin', 'hr'].includes(req.user.role)) return next();

  Promise.resolve()
    .then(async () => {
      const settings = await getSettings();
      const policyRequired = mfaRequiredForPrivileged(settings);
      if (policyRequired && !req.user.mfaEnabled) {
        return res.status(403).json({
          error: 'MFA enrollment is required before accessing privileged resources.',
          mfaRequired: true,
          mfaSetupRequired: true,
        });
      }
      if (req.user.mfaEnabled && !req.sessionDoc?.mfaVerified) {
        return res.status(403).json({ error: 'Multi-factor authentication (MFA) verification required.', mfaRequired: true });
      }
      return next();
    })
    .catch(next);
}

function requireHrOrAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required.' });
  if (req.user.role !== 'hr' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Only Admins and authorized HR staff can access this resource.' });
  }
  return requireMfaIfNeeded(req, res, next);
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required.' });
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Administrator privileges required.' });
  }
  return requireMfaIfNeeded(req, res, next);
}

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  OTP_TTL_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  LOGIN_MAX_FAILURES,
  LOGIN_LOCK_MS,
  hashToken,
  hashPassword,
  verifyPassword,
  createSession,
  rotateSession,
  clearSession,
  revokeAllUserSessions,
  revokeSessionById,
  issueOtp,
  verifyAndConsumeOtp,
  generateMfaSetup,
  verifyTotpCode,
  encryptMfaSecret,
  decryptMfaSecret,
  getAssignedRoleIds,
  sanitizeUser,
  attachUser,
  requireAuth,
  requireVerified,
  mfaRequiredForPrivileged,
  requireMfaIfNeeded,
  requireHrOrAdmin,
  requireAdmin,
};
