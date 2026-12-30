'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { getEncryptionKeyBytes } = require('../config/env');
const { hmacSha256Hex, timingSafeEqualHex } = require('./crypto');
const { createReadStream, createWriteStream } = require('fs');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads'));

function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function generateStoredFileName(extension = 'pdf') {
  if (!['pdf', 'jpg', 'png'].includes(extension)) throw new Error('Unsupported upload file extension.');
  const prefix = extension === 'pdf' ? 'cv' : 'photo';
  return `${prefix}_${Date.now()}_${crypto.randomBytes(12).toString('hex')}.${extension}`;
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

async function compressPdfIfSmaller(filePath) {
  const compressedPath = `${filePath}.gz`;
  const temporaryPath = `${compressedPath}.tmp`;
  const originalStat = await fs.promises.stat(filePath);
  let compressedFileCreated = false;

  try {
    await pipeline(
      createReadStream(filePath),
      zlib.createGzip({ level: zlib.constants.Z_BEST_SPEED }),
      createWriteStream(temporaryPath, { flags: 'wx', mode: 0o600 })
    );
    const compressedStat = await fs.promises.stat(temporaryPath);
    if (compressedStat.size >= originalStat.size) {
      await fs.promises.unlink(temporaryPath);
      return { filePath, fileName: path.basename(filePath), storedSize: originalStat.size, compressed: false };
    }

    await fs.promises.rename(temporaryPath, compressedPath);
    compressedFileCreated = true;
    await fs.promises.unlink(filePath);
    return { filePath: compressedPath, fileName: path.basename(compressedPath), storedSize: compressedStat.size, compressed: true };
  } catch (error) {
    await fs.promises.unlink(temporaryPath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    });
    if (compressedFileCreated) {
      await fs.promises.unlink(compressedPath).catch((cleanupError) => {
        if (cleanupError.code !== 'ENOENT') throw cleanupError;
      });
    }
    throw error;
  }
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
 * Finds orphaned application uploads in UPLOAD_DIR older than maxAgeMs that aren't referenced by an application.
 */
function findOrphanedFiles(referencedNamesSet, maxAgeMs = 60 * 60 * 1000) {
  ensureUploadDir();
  const now = Date.now();
  const orphans = [];
  for (const name of fs.readdirSync(UPLOAD_DIR)) {
    if (!/\.(?:pdf(?:\.gz)?|jpg|png)(?:\.tmp)?$/i.test(name)) continue;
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
  compressPdfIfSmaller,
  resolveSafePath,
  safeUnlink,
  deleteStoredFile,
  createSignedDownloadToken,
  verifySignedDownloadToken,
  sanitizeDownloadFilename,
  findOrphanedFiles,
};
