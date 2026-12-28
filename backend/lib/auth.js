'use strict';

const crypto = require('crypto');
const { getCollection } = require('./db');

const SESSION_COOKIE = 'msd_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const OTP_TTL_MS = 1000 * 60 * 15; // 15 minutes
const OTP_RESEND_COOLDOWN_MS = 1000 * 45; // 45 seconds
const OTP_MAX_ATTEMPTS = 5;

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  });
  return out;
}

async function createSession(res, userId) {
  const now = Date.now();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const session = {
    tokenHash: hashToken(rawToken),
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_TTL_MS,
    expiresOn: new Date(now + SESSION_TTL_MS),
  };
  await getCollection('sessions').insertOne({ ...session, _id: session.tokenHash });

  const isProd = process.env.NODE_ENV === 'production';
  const cookieParts = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isProd) cookieParts.push('Secure');
  res.setHeader('Set-Cookie', cookieParts.join('; '));
  return rawToken;
}

async function clearSession(req, res) {
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (raw) {
    await getCollection('sessions').deleteOne({ tokenHash: hashToken(raw) });
  }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    firstName: u.firstName || (u.name || '').split(/\s+/)[0] || 'User',
    email: u.email,
    role: u.role, // 'user' | 'hr' | 'admin'
    verified: Boolean(u.verified),
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

function attachUser(req, _res, next) {
  (async () => {
    const cookies = parseCookies(req);
    const raw = cookies[SESSION_COOKIE];
    req.user = null;
    if (!raw) return;

    const session = await getCollection('sessions').findOne({
      tokenHash: hashToken(raw),
      expiresAt: { $gt: Date.now() },
    });
    if (session) req.user = await getCollection('users').findOne({ id: session.userId });
  })().then(() => next(), next);
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  next();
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

function requireHrOrAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in required.' });
  }
  if (req.user.role !== 'hr' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Only Admins and authorized HR staff can view the HR Dashboard.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Administrator privileges required.' });
  }
  next();
}

module.exports = {
  OTP_TTL_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  hashToken,
  hashPassword,
  verifyPassword,
  generateSixDigitOtp,
  createSession,
  clearSession,
  sanitizeUser,
  attachUser,
  requireAuth,
  requireVerified,
  requireHrOrAdmin,
  requireAdmin,
};
