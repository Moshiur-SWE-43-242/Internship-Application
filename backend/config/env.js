'use strict';

const crypto = require('crypto');

function boolEnv(name, fallback = false) {
  const val = process.env[name];
  if (val === undefined || val === '') return fallback;
  return String(val).toLowerCase() === 'true' || val === '1';
}

function intEnv(name, fallback) {
  const val = Number(process.env[name]);
  return Number.isFinite(val) ? Math.trunc(val) : fallback;
}

/**
 * Validates and normalizes runtime configuration.
 * In production, missing critical secrets fail fast at boot.
 */
function loadConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  const config = {
    nodeEnv,
    isProd,
    isTest,
    port: intEnv('PORT', 4173),
    host: process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1'),
    trustProxy: boolEnv('TRUST_PROXY', false),
    allowedOrigins: String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    mongoUri: String(process.env.MONGODB_URI || '').trim(),
    mongoDb: String(process.env.MONGODB_DB || '').trim(),
    redisUrl: String(process.env.REDIS_URL || '').trim(),
    secretsEncryptionKey: String(process.env.SECRETS_ENCRYPTION_KEY || '').trim(),
    sessionSigningKey: String(process.env.SESSION_SIGNING_KEY || '').trim(),
    malwareScanMode: String(process.env.MALWARE_SCAN_MODE || 'optional').toLowerCase(), // off | optional | required
    clamavHost: String(process.env.CLAMAV_HOST || '').trim(),
    clamavPort: intEnv('CLAMAV_PORT', 3310),
    mfaRequiredForPrivileged: boolEnv('MFA_REQUIRED_FOR_PRIVILEGED', isProd),
    maxPdfBytes: intEnv('MAX_PDF_BYTES', 10 * 1024 * 1024),
    signedUrlTtlSec: intEnv('SIGNED_URL_TTL_SEC', 120),
    otpTtlMs: intEnv('OTP_TTL_MS', 5 * 60 * 1000), // 5 minutes
    otpResendCooldownMs: intEnv('OTP_RESEND_COOLDOWN_MS', 60 * 1000), // 60 seconds
    otpMaxAttempts: intEnv('OTP_MAX_ATTEMPTS', 5),
    sessionTtlMs: intEnv('SESSION_TTL_MS', 7 * 24 * 60 * 60 * 1000),
    enableTransactions: boolEnv('MONGODB_TRANSACTIONS', true),
  };

  if (isProd) {
    const missing = [];
    if (!config.mongoUri) missing.push('MONGODB_URI');
    if (!config.mongoDb) missing.push('MONGODB_DB');
    if (!config.secretsEncryptionKey) missing.push('SECRETS_ENCRYPTION_KEY');
    if (config.secretsEncryptionKey && Buffer.from(config.secretsEncryptionKey, 'base64').length < 32 && !/^[a-f0-9]{64,}$/i.test(config.secretsEncryptionKey)) {
      throw new Error('SECRETS_ENCRYPTION_KEY must be at least 32 bytes (64 hex chars or base64-encoded 32+ bytes).');
    }
    if (missing.length) {
      throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
    }
    if (config.malwareScanMode === 'off') {
      console.warn('[CONFIG] WARNING: MALWARE_SCAN_MODE=off in production.');
    }
  }

  return config;
}

// Ephemeral fallback ONLY for development/test when env key is absent; warns loudly.
let devFallbackKey = null;
function getEncryptionKeyBytes(config) {
  const raw = (config ? config.secretsEncryptionKey : process.env.SECRETS_ENCRYPTION_KEY || '').trim();
  if (raw) {
    if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length >= 32) return b64.subarray(0, 32);
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  if ((process.env.NODE_ENV || 'development') === 'production') {
    throw new Error('SECRETS_ENCRYPTION_KEY is required in production.');
  }
  if (!devFallbackKey) {
    // Derive a deterministic dev key from machine/env context so restarts in dev stay readable,
    // NEVER used in production (production requires SECRETS_ENCRYPTION_KEY).
    devFallbackKey = crypto
      .createHash('sha256')
      .update(`msd-dev-local-key:${process.cwd()}:${process.env.MONGODB_DB || 'dev'}`)
      .digest();
    console.warn('[CRYPTO] Using ephemeral dev encryption key. Set SECRETS_ENCRYPTION_KEY in .env for persistent secret protection.');
  }
  return devFallbackKey;
}

module.exports = {
  loadConfig,
  getEncryptionKeyBytes,
  boolEnv,
  intEnv,
};
