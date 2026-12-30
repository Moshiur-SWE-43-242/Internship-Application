'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { compressPdfIfSmaller } = require('../lib/storage');

test('PDF storage compression is lossless and keeps the original when gzip is larger', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msd-pdf-compress-'));
  try {
    const compressiblePath = path.join(dir, 'compressible.pdf');
    const compressiblePdf = Buffer.from(`%PDF-1.4\n${'0'.repeat(500000)}\n%%EOF\n`);
    fs.writeFileSync(compressiblePath, compressiblePdf);
    const compressed = await compressPdfIfSmaller(compressiblePath);
    assert.equal(compressed.compressed, true);
    assert.ok(compressed.storedSize < compressiblePdf.length);
    assert.deepEqual(zlib.gunzipSync(fs.readFileSync(compressed.filePath)), compressiblePdf);

    const alreadyCompressedPath = path.join(dir, 'already-compressed.pdf');
    const alreadyCompressedPdf = crypto.randomBytes(64 * 1024);
    fs.writeFileSync(alreadyCompressedPath, alreadyCompressedPdf);
    const unchanged = await compressPdfIfSmaller(alreadyCompressedPath);
    assert.equal(unchanged.compressed, false);
    assert.equal(unchanged.filePath, alreadyCompressedPath);
    assert.deepEqual(fs.readFileSync(alreadyCompressedPath), alreadyCompressedPdf);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
