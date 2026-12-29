'use strict';

const crypto = require('crypto');
const { getEncryptionKeyBytes } = require('../config/env');

const ENVELOPE_ALG = 'aes-256-gcm';
const ENVELOPE_VERSION = 1;

function sha256Hex(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function hmacSha256Hex(raw, keyBytes) {
  return crypto.createHmac('sha256', keyBytes).update(String(raw)).digest('hex');
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function isEncryptedEnvelope(val) {
  return (
    val !== null &&
    typeof val === 'object' &&
    val.v === ENVELOPE_VERSION &&
    val.alg === ENVELOPE_ALG &&
    typeof val.iv === 'string' &&
    typeof val.tag === 'string' &&
    typeof val.ct === 'string'
  );
}

/**
 * Encrypts sensitive string secrets (SMTP password, MFA TOTP secret) using AES-256-GCM
 * with authenticated additional data (AAD) so ciphertext cannot be swapped across fields.
 */
function encryptSecret(plaintext, aad = 'msd-secret') {
  if (!plaintext) return null;
  const key = getEncryptionKeyBytes();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ENVELOPE_ALG, key, iv);
  cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: ENVELOPE_VERSION,
    alg: ENVELOPE_ALG,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: encrypted.toString('base64'),
  };
}

/**
 * Decrypts AES-256-GCM envelope. Throws if tampered or wrong key.
 * If legacy plaintext string is encountered, returns it ONLY when allowLegacyPlaintext is true.
 */
function decryptSecret(value, aad = 'msd-secret', { allowLegacyPlaintext = false } = {}) {
  if (!value) return '';
  if (typeof value === 'string') {
    if (allowLegacyPlaintext) return value;
    throw new Error('Refusing to read unencrypted secret.');
  }
  if (!isEncryptedEnvelope(value)) {
    throw new Error('Invalid encrypted secret envelope.');
  }
  const key = getEncryptionKeyBytes();
  const decipher = crypto.createDecipheriv(ENVELOPE_ALG, key, Buffer.from(value.iv, 'base64'));
  decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(value.ct, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function randomTokenHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateBackupCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

function hashIp(ip) {
  if (!ip) return '';
  const key = getEncryptionKeyBytes();
  return hmacSha256Hex(String(ip), key).slice(0, 24);
}

module.exports = {
  sha256Hex,
  hmacSha256Hex,
  timingSafeEqualHex,
  isEncryptedEnvelope,
  encryptSecret,
  decryptSecret,
  randomTokenHex,
  generateSixDigitOtp,
  generateBackupCodes,
  hashIp,
};
