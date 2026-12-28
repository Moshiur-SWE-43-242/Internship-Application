'use strict';

const crypto = require('crypto');
const { timingSafeEqualHex } = require('../lib/crypto');

const CSRF_COOKIE = 'msd_csrf';
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function getOrIssueCsrfToken(req, res) {
  const cookies = parseCookies(req);
  let token = cookies[CSRF_COOKIE];
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    token = crypto.randomBytes(32).toString('hex');
    const isProd = process.env.NODE_ENV === 'production';
    const parts = [
      `${CSRF_COOKIE}=${token}`,
      'Path=/',
      'SameSite=Lax',
      'Max-Age=604800',
    ];
    if (isProd) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  }
  return token;
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (!origin && !referer) return true; // Non-browser clients (curl/supertest) still require CSRF header when cookie present

  const host = req.headers.host;
  const allowedList = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const checkUrl = (raw) => {
    try {
      const u = new URL(raw);
      if (allowedList.includes(u.origin)) return true;
      return u.host === host;
    } catch {
      return false;
    }
  };

  if (origin) return checkUrl(origin);
  if (referer) return checkUrl(referer);
  return false;
}

/**
 * Protects all state-changing API requests using Double-Submit CSRF token + Origin/Referer checks.
 */
function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }

  const cookies = parseCookies(req);
  const cookieToken = cookies[CSRF_COOKIE];
  const headerToken = String(req.headers[CSRF_HEADER] || '').trim();
  const hasSessionCookie = Boolean(cookies.msd_session);

  // Enforce CSRF token whenever a CSRF cookie or authenticated session cookie is present.
  if (hasSessionCookie || cookieToken) {
    if (!cookieToken || !headerToken || !timingSafeEqualHex(cookieToken, headerToken)) {
      return res.status(403).json({ error: 'Invalid or missing CSRF token. Please refresh the page and try again.' });
    }
  }

  next();
}

module.exports = {
  CSRF_COOKIE,
  CSRF_HEADER,
  parseCookies,
  getOrIssueCsrfToken,
  csrfProtection,
};
