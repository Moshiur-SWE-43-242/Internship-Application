'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getEncryptionKeyBytes } = require('../config/env');
const { hmacSha256Hex, timingSafeEqualHex } = require('./crypto');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads'));

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function generateStoredFileName() {
  return `cv_${Date.now()}_${crypto.randomBytes(12).toString('hex')}.pdf`;
}

function resolveSafePath(storedFileName) {
  const base = path.basename(String(storedFileName || ''));
  if (!base || base === '.' || base === '..') return null;
  const resolved = path.resolve(UPLOAD_DIR, base);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return null;
  return resolved;
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function deleteStoredFile(storedFileName) {
  const full = resolveSafePath(storedFileName);
  if (full) safeUnlink(full);
}

function createSignedDownloadToken({ refId, userId, fileKey = 'cv', ttlSec = 120 }) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${refId}|${userId}|${fileKey}|${exp}`;
  const sig = hmacSha256Hex(payload, getEncryptionKeyBytes());
  return { exp, sig };
}

function verifySignedDownloadToken({ refId, userId, fileKey = 'cv', exp, sig }) {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  if (!sig) return false;
  const payload = `${refId}|${userId}|${fileKey}|${expNum}`;
  const expected = hmacSha256Hex(payload, getEncryptionKeyBytes());
  return timingSafeEqualHex(String(sig), expected);
}

function sanitizeDownloadFilename(name, fallback = 'document.pdf') {
  const base = path.basename(String(name || fallback));
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').trim();
  return cleaned.endsWith('.pdf') ? cleaned : `${cleaned || 'document'}.pdf`;
}

/**
 * Finds orphaned PDF files in UPLOAD_DIR older than maxAgeMs that aren't referenced by any application.
 */
function findOrphanedFiles(referencedNamesSet, maxAgeMs = 60 * 60 * 1000) {
  ensureUploadDir();
  const now = Date.now();
  const orphans = [];
  for (const name of fs.readdirSync(UPLOAD_DIR)) {
    if (!/\.pdf$/i.test(name)) continue;
    if (referencedNamesSet.has(name)) continue;
    const full = resolveSafePath(name);
    if (!full) continue;
    try {
      const stat = fs.statSync(full);
      if (now - stat.mtimeMs > maxAgeMs) orphans.push({ name, full, size: stat.size });
    } catch {}
  }
  return orphans;
}

module.exports = {
  DATA_DIR,
  UPLOAD_DIR,
  ensureUploadDir,
  generateStoredFileName,
  resolveSafePath,
  safeUnlink,
  deleteStoredFile,
  createSignedDownloadToken,
  verifySignedDownloadToken,
  sanitizeDownloadFilename,
  findOrphanedFiles,
};
