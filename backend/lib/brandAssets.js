'use strict';

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { getCollection } = require('./db');
const { UPLOAD_DIR } = require('./storage');

const BRAND_ASSET_DIR = path.join(UPLOAD_DIR, 'branding');
const BRAND_ASSET_SLOTS = new Set(['logo', 'banner', 'chairman', 'viceChairman']);
const MAX_IMAGE_DIMENSION = 8192;
const MAX_IMAGE_PIXELS = 25000000;

function assertDimensions(width, height) {
  if (!width || !height || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) {
    throw new Error('Image dimensions must be no larger than 8192 × 8192 and 25 megapixels.');
  }
}

function inspectPng(buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length < 45 || !buffer.subarray(0, 8).equals(signature)) return null;

  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('The PNG image header is invalid.');
  }

  let offset = 8;
  let sawEnd = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const end = offset + length + 12;
    if (end > buffer.length) throw new Error('The PNG image data is truncated.');
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'IEND') {
      if (length !== 0 || end !== buffer.length) throw new Error('The PNG image ending is invalid.');
      sawEnd = true;
      break;
    }
    offset = end;
  }
  if (!sawEnd) throw new Error('The PNG image is incomplete.');
  assertDimensions(width, height);
  return { extension: 'png', mimeType: 'image/png', width, height };
}

function inspectJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) {
    throw new Error('The JPEG image is incomplete.');
  }

  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset < buffer.length - 2) {
    if (buffer[offset] !== 0xff) throw new Error('The JPEG image structure is invalid.');
    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) throw new Error('The JPEG image data is truncated.');
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) throw new Error('The JPEG image data is invalid.');
    if (startOfFrame.has(marker)) {
      if (segmentLength < 7) throw new Error('The JPEG image dimensions are invalid.');
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      assertDimensions(width, height);
      return { extension: 'jpg', mimeType: 'image/jpeg', width, height };
    }
    offset += segmentLength;
  }
  throw new Error('The JPEG image dimensions could not be read.');
}

function inspectBrandImage(buffer, declaredMimeType) {
  if (!Buffer.isBuffer(buffer)) throw new Error('Choose a JPEG or PNG image.');
  const image = inspectPng(buffer) || inspectJpeg(buffer);
  if (!image) throw new Error('Only JPEG and PNG images are accepted.');
  if (declaredMimeType && declaredMimeType !== image.mimeType && declaredMimeType !== 'application/octet-stream') {
    throw new Error('The image content does not match its file type.');
  }
  return image;
}

function getBrandAssetPath(fileName) {
  if (typeof fileName !== 'string' || !/^brand-[0-9a-f-]{36}\.(?:png|jpg)$/i.test(fileName)) return null;
  const resolved = path.resolve(BRAND_ASSET_DIR, fileName);
  return resolved.startsWith(BRAND_ASSET_DIR + path.sep) ? resolved : null;
}

async function saveBrandAsset(buffer, image) {
  const fileName = `brand-${crypto.randomUUID()}.${image.extension}`;
  await getCollection('brandAssets').insertOne({
    _id: fileName,
    data: buffer.toString('base64'),
    mimeType: image.mimeType,
    createdAt: new Date(),
  });
  return fileName;
}

async function removeBrandAsset(fileName) {
  if (!getBrandAssetPath(fileName)) return;
  await getCollection('brandAssets').deleteOne({ _id: fileName });
  const filePath = getBrandAssetPath(fileName);
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

async function getBrandAsset(fileName) {
  if (!getBrandAssetPath(fileName)) return null;
  const stored = await getCollection('brandAssets').findOne(
    { _id: fileName },
    { projection: { data: 1, mimeType: 1, _id: 0 } }
  );
  if (stored) {
    return {
      buffer: Buffer.from(stored.data, 'base64'),
      mimeType: stored.mimeType,
    };
  }

  const filePath = getBrandAssetPath(fileName);
  try {
    return {
      buffer: await fs.readFile(filePath),
      mimeType: fileName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
    };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function brandAssetExists(fileName) {
  return Boolean(await getBrandAsset(fileName));
}

module.exports = {
  BRAND_ASSET_DIR,
  BRAND_ASSET_SLOTS,
  brandAssetExists,
  getBrandAsset,
  getBrandAssetPath,
  inspectBrandImage,
  removeBrandAsset,
  saveBrandAsset,
};
