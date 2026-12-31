'use strict';

require('dotenv').config();
const fs = require('fs');
const { initializeDatabase, closeDatabase, getCollection, getSettings } = require('../lib/db');
const { findOrphanedFiles, safeUnlink } = require('../lib/storage');
const { BRAND_ASSET_DIR, getBrandAssetPath, removeBrandAsset } = require('../lib/brandAssets');
const logger = require('../lib/logger');

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await initializeDatabase();

  const apps = await getCollection('applications')
    .find({}, { projection: { storedFileName: 1, extraAttachments: 1 } })
    .toArray();

  const referenced = new Set();
  for (const app of apps) {
    if (app.storedFileName) referenced.add(app.storedFileName);
    if (app.photoFileName) referenced.add(app.photoFileName);
    if (Array.isArray(app.extraAttachments)) {
      app.extraAttachments.forEach((a) => a.storedFileName && referenced.add(a.storedFileName));
    }
  }

  const orphans = findOrphanedFiles(referenced, 60 * 60 * 1000);
  logger.info('Orphaned upload scan complete', { orphanCount: orphans.length, dryRun });

  if (!dryRun) {
    for (const o of orphans) {
      safeUnlink(o.full);
      logger.info('Removed orphaned upload', { file: o.name, size: o.size });
    }
  }

  const [settings, aboutImages] = await Promise.all([
    getSettings(),
    getCollection('aboutContent').distinct('image', { image: { $type: 'string' } }),
  ]);
  const referencedBrandImages = new Set([
    ...Object.values(settings.brandAssets || {}),
    ...aboutImages,
  ]);
  let orphanBrandCount = 0;
  const storedBrandAssets = await getCollection('brandAssets')
    .find({ createdAt: { $lt: new Date(Date.now() - 60 * 60 * 1000) } }, { projection: { _id: 1 } })
    .toArray();
  for (const asset of storedBrandAssets) {
    if (referencedBrandImages.has(asset._id)) continue;
    orphanBrandCount += 1;
    if (!dryRun) {
      await removeBrandAsset(asset._id);
      logger.info('Removed orphaned brand image', { file: asset._id });
    }
  }
  if (fs.existsSync(BRAND_ASSET_DIR)) {
    for (const name of fs.readdirSync(BRAND_ASSET_DIR)) {
      const filePath = getBrandAssetPath(name);
      if (!filePath || referencedBrandImages.has(name)) continue;
      try {
        const stat = fs.statSync(filePath);
        if (Date.now() - stat.mtimeMs <= 60 * 60 * 1000) continue;
        orphanBrandCount += 1;
        if (!dryRun) {
          await removeBrandAsset(name);
          logger.info('Removed orphaned brand image', { file: name, size: stat.size });
        }
      } catch (error) {
        logger.warn('Could not inspect orphaned brand image', { file: name, error: error.message });
      }
    }
  }
  logger.info('Orphaned brand image scan complete', { orphanCount: orphanBrandCount, dryRun });
  await closeDatabase();
}

main().catch(async (err) => {
  logger.error('Orphan cleanup failed', { error: err.message });
  await closeDatabase().catch(() => {});
  process.exitCode = 1;
});
