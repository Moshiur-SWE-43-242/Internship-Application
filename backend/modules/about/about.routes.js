'use strict';

const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { getCollection, getSettings } = require('../../lib/db');
const { requireAdmin } = require('../../lib/auth');
const { createLimiter } = require('../../lib/rateLimiter');
const {
  brandAssetExists,
  getBrandAsset,
  getBrandAssetPath,
  inspectBrandImage,
  removeBrandAsset,
  saveBrandAsset,
} = require('../../lib/brandAssets');
const { CACHE_PREFIX, configuredTtl, invalidateCacheByPattern, remember } = require('../../lib/cache');
const { logAudit } = require('../audit/audit.service');

const publicRouter = express.Router();
const adminRouter = express.Router();
const content = () => getCollection('aboutContent');
const STATUSES = ['draft', 'published', 'unpublished', 'archived'];
const STATUS_SCHEMA = z.enum(STATUSES);
const MAX_ORDER = 500;
const LEADERS = [
  { slot: 'chairman', name: 'Md Moshiur Rahaman Riat', designation: 'Chairman & CEO', messageKey: 'chairmanMessage' },
  { slot: 'viceChairman', name: 'Nadia Ahmed Mithila', designation: 'Vice Chairman & Managing Director', messageKey: 'managingDirectorMessage' },
];
const LEADER_BY_SLOT = new Map(LEADERS.map((leader) => [leader.slot, leader]));
const LEADER_ORDER = new Map(LEADERS.map((leader, index) => [leader.slot, index]));
const DEPARTMENT_SLOTS = new Set(['1', '2', '3', '4']);
const aboutWriteLimiter = createLimiter({
  prefix: 'about-write',
  windowMs: 15 * 60 * 1000,
  limit: 100,
  message: 'Too many About CMS changes. Please try again later.',
});
const aboutImageLimiter = createLimiter({
  prefix: 'about-image',
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: 'Too many About image uploads. Please try again later.',
});

const optionalText = (max) => z.string().max(max).optional().default('');
const requiredText = (max) => z.string().trim().min(1).max(max);
const commonFields = {
  organization: optionalText(180),
  text: optionalText(2500),
  bio: optionalText(1600),
  department: optionalText(160),
  experience: optionalText(500),
  profileUrl: z.string().max(500).optional().default('').refine((value) => !value || isSafeUrl(value), 'Profile URL must be a valid HTTP(S) URL.'),
  image: z.string().max(80).optional().default('').refine((value) => !value || isAssetName(value), 'Image reference is invalid.'),
  displayOrder: z.coerce.number().int().min(0).max(MAX_ORDER).optional().default(0),
  status: STATUS_SCHEMA.optional().default('draft'),
};
const memberSchema = z.object({
  ...commonFields,
  name: requiredText(160),
  designation: requiredText(160),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).optional().default([]),
  id: z.string().optional(),
  kind: z.literal('member').optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  publishedAt: z.string().nullable().optional(),
}).strict();
const reviewSchema = z.object({
  ...commonFields,
  name: requiredText(160),
  designation: requiredText(160),
  text: requiredText(2500),
  rating: z.coerce.number().int().min(1).max(5).nullable().optional().default(null),
  id: z.string().optional(),
  kind: z.literal('review').optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  publishedAt: z.string().nullable().optional(),
}).strict();
const interviewSchema = z.object({
  ...commonFields,
  name: requiredText(160),
  designation: requiredText(160),
  id: z.string().optional(),
  kind: z.literal('interview').optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  publishedAt: z.string().nullable().optional(),
}).strict();
const departmentSchema = z.object({
  name: optionalText(160),
  description: optionalText(1000),
  icon: optionalText(40),
  status: STATUS_SCHEMA.optional().default('draft'),
  displayOrder: z.coerce.number().int().min(0).max(MAX_ORDER).optional().default(0),
}).strict();

function isAssetName(value) {
  return typeof value === 'string' && /^brand-[0-9a-f-]{36}\.(?:png|jpg)$/i.test(value);
}

function isSafeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateBody(schema, req, res) {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid About content.', details: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return null;
  }
  return parsed.data;
}

function slotOrRespond(slot, res) {
  if (!DEPARTMENT_SLOTS.has(String(slot))) {
    res.status(409).json({ error: 'Department slot must be between 1 and 4.' });
    return null;
  }
  return Number(slot);
}

async function getConfiguredLeaderPhoto(settings, slot) {
  const fileName = settings.brandAssets?.[slot];
  return brandAssetExists(fileName);
}

async function invalidatePublicAbout() {
  await invalidateCacheByPattern(`${CACHE_PREFIX}public-about:*`);
}

async function safeAudit(req, action, kind, id, metadata = {}) {
  await logAudit({
    action: `admin.about.${action}`,
    targetType: kind,
    targetId: id,
    metadata,
    req,
  });
}

function setStatusFields(existing, status, now) {
  return {
    status,
    publishedAt: status === 'published' ? (existing?.publishedAt || now) : null,
  };
}

async function getPublishedAbout() {
  const records = await content().find({ status: 'published' }, { projection: { _id: 0 } }).toArray();
  const leaders = records.filter((record) => record.kind === 'leadership')
    .map((record) => {
      const fixed = LEADER_BY_SLOT.get(record.slot);
      if (!fixed) return null;
      return {
        id: record.id,
        kind: 'leadership',
        slot: fixed.slot,
        name: record.name || fixed.name,
        designation: record.designation || fixed.designation,
        message: record.message || '',
        imageUrl: `/api/brand-assets/${fixed.slot}`,
        status: record.status,
        displayOrder: record.displayOrder || 0,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        publishedAt: record.publishedAt,
      };
    }).filter(Boolean).sort((a, b) => LEADER_ORDER.get(a.slot) - LEADER_ORDER.get(b.slot));
  const departmentRecords = records.filter((record) => record.kind === 'department');
  const memberRecords = records.filter((record) => record.kind === 'member');
  const departments = departmentRecords.map((department) => {
    const members = memberRecords.filter((member) => member.departmentId === department.id)
      .map(publicContentRecord).sort(byOrder);
    return {
      ...publicContentRecord(department),
      slot: department.slot,
      members,
    };
  }).filter((department) => Boolean(String(department.name || '').trim())
    && (Boolean(String(department.description || '').trim()) || department.members.length > 0))
    .sort(byOrder);
  const reviews = records.filter((record) => record.kind === 'review').map(publicContentRecord).sort(byOrder);
  const interviewBoard = records.filter((record) => record.kind === 'interview').map(publicContentRecord).sort(byOrder);
  const result = {};
  if (leaders.length) result.leadership = leaders;
  if (departments.length) result.departments = departments;
  if (reviews.length) result.reviews = reviews;
  if (interviewBoard.length) result.interviewBoard = interviewBoard;
  return result;
}

function byOrder(a, b) {
  return (a.displayOrder || 0) - (b.displayOrder || 0) || String(a.id).localeCompare(String(b.id));
}

function publicContentRecord(record) {
  const { _id, ...safe } = record;
  return {
    ...safe,
    ...(safe.image ? { imageUrl: `/api/public/about/images/${encodeURIComponent(safe.image)}` } : {}),
  };
}

publicRouter.get('/', async (_req, res) => {
  const [data, settings] = await Promise.all([remember(
    `${CACHE_PREFIX}public-about:v1`,
    configuredTtl('CACHE_TTL_PUBLIC_ABOUT_SEC', 300),
    getPublishedAbout
  ), getSettings()]);
  if (data.leadership) {
    data.leadership = data.leadership.map((leader) => ({
      ...leader,
      message: settings[LEADER_BY_SLOT.get(leader.slot).messageKey] || '',
    }));
  }
  res.json(data);
});

adminRouter.use(requireAdmin);
adminRouter.use((req, res, next) => {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) return next();
  const imageUploadRequest = req.method === 'POST' && req.path === '/images';
  return (imageUploadRequest ? aboutImageLimiter : aboutWriteLimiter)(req, res, () => {
    if (imageUploadRequest) return aboutWriteLimiter(req, res, next);
    return next();
  });
});

adminRouter.get('/', async (_req, res) => {
  const [docs, settings] = await Promise.all([
    content().find({}, { projection: { _id: 0 } }).toArray(),
    getSettings(),
  ]);
  const statusBySlot = new Map(docs.filter((doc) => doc.kind === 'leadership').map((doc) => [doc.slot, doc]));
  const leadership = await Promise.all(LEADERS.map(async (leader) => {
    const record = statusBySlot.get(leader.slot);
    return {
      ...(record || {}),
      id: record?.id || null,
      kind: 'leadership',
      slot: leader.slot,
      name: record?.name || leader.name,
      designation: record?.designation || leader.designation,
      status: record?.status || 'draft',
      message: settings[leader.messageKey] ?? record?.message ?? '',
      displayOrder: record?.displayOrder || 0,
      photoConfigured: await getConfiguredLeaderPhoto(settings, leader.slot),
    };
  }));
  const departments = Array.from({ length: 4 }, (_, index) => {
    const slot = index + 1;
    const record = docs.find((doc) => doc.kind === 'department' && doc.slot === slot);
    const members = record ? docs.filter((doc) => doc.kind === 'member' && doc.departmentId === record.id).sort(byOrder) : [];
    return {
      ...(record || {}),
      id: record?.id || null,
      kind: 'department',
      slot,
      name: record?.name || '',
      description: record?.description || '',
      icon: record?.icon || '',
      status: record?.status || 'draft',
      displayOrder: record?.displayOrder ?? slot,
      members: members.map(adminContentRecord),
    };
  });
  res.json({
    leadership,
    departments,
    reviews: docs.filter((doc) => doc.kind === 'review').sort(byOrder).map(adminContentRecord),
    interviewBoard: docs.filter((doc) => doc.kind === 'interview').sort(byOrder).map(adminContentRecord),
  });
});

function adminContentRecord(record) {
  const { _id, ...safe } = record;
  return safe;
}

adminRouter.put('/leadership/:slot', async (req, res) => {
  const slot = String(req.params.slot);
  const leader = LEADER_BY_SLOT.get(slot);
  if (!leader) return res.status(409).json({ error: 'Unknown leadership slot.' });
  const schema = z.object({
    status: STATUS_SCHEMA.optional(),
    name: z.string().trim().min(1).max(160).optional(),
    designation: z.string().trim().min(1).max(160).optional(),
    message: z.string().trim().max(2500).optional(),
  }).passthrough();
  const data = validateBody(schema, req, res);
  if (!data) return;
  const collection = content();
  const existing = await collection.findOne({ kind: 'leadership', slot });
  const status = data.status || existing?.status || 'draft';
  const settings = await getSettings();
  if (data.status === 'published' && !await getConfiguredLeaderPhoto(settings, slot)) {
    return res.status(409).json({ error: 'Upload the required leadership portrait before publishing this profile.' });
  }
  if (data.message !== undefined) {
    await getCollection('settings').updateOne(
      { _id: 'site' },
      { $set: { [leader.messageKey]: data.message } },
      { upsert: true }
    );
  }
  const now = new Date().toISOString();
  const id = existing?.id || crypto.randomUUID();
  const statusFields = setStatusFields(existing, status, now);
  const record = {
    ...(existing || {}),
    id,
    kind: 'leadership',
    slot,
    name: data.name ?? existing?.name ?? leader.name,
    designation: data.designation ?? existing?.designation ?? leader.designation,
    message: data.message ?? settings[leader.messageKey] ?? existing?.message ?? '',
    displayOrder: existing?.displayOrder || 0,
    ...statusFields,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await collection.updateOne({ kind: 'leadership', slot }, { $set: record }, { upsert: true });
  if (!existing) await safeAudit(req, 'created', 'leadership', slot, { status });
  if (existing && existing.status !== status && ['published', 'unpublished', 'archived'].includes(status)) {
    await safeAudit(req, status, 'leadership', slot, { status });
  } else if (existing && existing.status === data.status) {
    await safeAudit(req, 'updated', 'leadership', slot, { status });
  } else if (existing) {
    await safeAudit(req, 'updated', 'leadership', slot, { status });
  }
  if (!existing && status === 'published') await safeAudit(req, 'published', 'leadership', slot, { status });
  await invalidatePublicAbout();
  res.json(record);
});

adminRouter.put('/departments/:slot', async (req, res) => {
  const slot = slotOrRespond(req.params.slot, res);
  if (slot === null) return;
  const data = validateBody(departmentSchema, req, res);
  if (!data) return;
  if (data.status === 'published' && !data.name.trim()) {
    return res.status(400).json({ error: 'A department needs a name before it can be published.' });
  }
  const collection = content();
  const existing = await collection.findOne({ kind: 'department', slot });
  const now = new Date().toISOString();
  const id = existing?.id || crypto.randomUUID();
  const statusFields = await setStatusFields(existing, data.status, now);
  const record = {
    ...(existing || {}),
    ...data,
    id,
    kind: 'department',
    slot,
    ...statusFields,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await collection.updateOne({ kind: 'department', slot }, { $set: record }, { upsert: true });
  if (!existing) await safeAudit(req, 'created', 'department', id, { slot });
  if (existing && existing.status !== data.status && ['published', 'unpublished', 'archived'].includes(data.status)) {
    await safeAudit(req, data.status, 'department', id, { slot });
  } else if (existing) {
    await safeAudit(req, 'updated', 'department', id, { slot, status: data.status });
  }
  if (!existing && data.status === 'published') await safeAudit(req, 'published', 'department', id, { slot });
  await invalidatePublicAbout();
  res.json(record);
});

async function cleanupUnusedImage(fileName) {
  if (!isAssetName(fileName)) return;
  const referenced = await content().countDocuments({ image: fileName });
  const settings = await getSettings();
  if (!referenced && !Object.values(settings.brandAssets || {}).includes(fileName)) {
    await removeBrandAsset(fileName);
  }
}

async function writeRecord(req, res, { kind, schema, query, extra = {} }) {
  const data = validateBody(schema, req, res);
  if (!data) return null;
  const collection = content();
  const existing = query ? await collection.findOne({ kind, ...query }) : null;
  if (query && !existing) {
    res.status(404).json({ error: 'About content was not found.' });
    return null;
  }
  const now = new Date().toISOString();
  const status = data.status || existing?.status || 'draft';
  const statusFields = setStatusFields(existing, status, now);
  const id = existing?.id || crypto.randomUUID();
  const previousImage = existing?.image;
  const record = {
    ...(existing || {}),
    ...data,
    ...extra,
    id,
    kind,
    ...statusFields,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await collection.updateOne({ kind, id }, { $set: record }, { upsert: true });
  if (previousImage && previousImage !== record.image) await cleanupUnusedImage(previousImage);
  if (!existing) await safeAudit(req, 'created', kind, id, { status });
  if (existing && existing.status !== status && ['published', 'unpublished', 'archived'].includes(status)) {
    await safeAudit(req, status, kind, id, { status });
  } else if (existing) {
    await safeAudit(req, 'updated', kind, id, { status });
  }
  if (!existing && status === 'published') await safeAudit(req, 'published', kind, id, { status });
  if (previousImage && previousImage !== record.image) {
    await safeAudit(req, 'image_replaced', kind, id, { hasReplacement: Boolean(record.image) });
  }
  await invalidatePublicAbout();
  return record;
}

adminRouter.post('/departments/:slot/members', async (req, res) => {
  const slot = slotOrRespond(req.params.slot, res);
  if (slot === null) return;
  const department = await content().findOne({ kind: 'department', slot });
  if (!department) return res.status(404).json({ error: 'Department was not found.' });
  const record = await writeRecord(req, res, {
    kind: 'member',
    schema: memberSchema,
    extra: { departmentId: department.id, departmentSlot: slot },
  });
  if (record) res.status(201).json(record);
});

adminRouter.put('/departments/:slot/members/:memberId', async (req, res) => {
  const slot = slotOrRespond(req.params.slot, res);
  if (slot === null) return;
  const department = await content().findOne({ kind: 'department', slot });
  if (!department) return res.status(404).json({ error: 'Department was not found.' });
  const record = await writeRecord(req, res, {
    kind: 'member',
    schema: memberSchema,
    query: { id: req.params.memberId, departmentId: department.id },
    extra: { departmentId: department.id, departmentSlot: slot },
  });
  if (record) res.json(record);
});

async function deleteRecord(req, res, kind, query) {
  const collection = content();
  const existing = await collection.findOne({ kind, ...query });
  if (!existing) return res.status(404).json({ error: 'About content was not found.' });
  await collection.deleteOne({ kind, id: existing.id });
  await safeAudit(req, 'deleted', kind, existing.id, { status: existing.status || 'draft' });
  await invalidatePublicAbout();
  if (existing.image) await cleanupUnusedImage(existing.image);
  res.json({ deleted: true, id: existing.id });
}

adminRouter.delete('/departments/:slot/members/:memberId', async (req, res) => {
  const slot = slotOrRespond(req.params.slot, res);
  if (slot === null) return;
  const department = await content().findOne({ kind: 'department', slot });
  if (!department) return res.status(404).json({ error: 'Department was not found.' });
  return deleteRecord(req, res, 'member', { id: req.params.memberId, departmentId: department.id });
});

function registerContentEndpoints(path, kind, schema) {
  adminRouter.post(path, async (req, res) => {
    const record = await writeRecord(req, res, { kind, schema });
    if (record) res.status(201).json(record);
  });
  adminRouter.put(`${path}/:id`, async (req, res) => {
    const record = await writeRecord(req, res, { kind, schema, query: { id: req.params.id } });
    if (record) res.json(record);
  });
  adminRouter.delete(`${path}/:id`, (req, res) => deleteRecord(req, res, kind, { id: req.params.id }));
}

registerContentEndpoints('/reviews', 'review', reviewSchema);
registerContentEndpoints('/interview-board', 'interview', interviewSchema);

adminRouter.get('/leadership/:slot/image', async (req, res, next) => {
  const leader = LEADER_BY_SLOT.get(String(req.params.slot));
  if (!leader) return res.status(404).json({ error: 'Leadership image not found.' });
  const settings = await getSettings();
  const fileName = settings.brandAssets?.[leader.slot];
  if (!getConfiguredLeaderPhoto(settings, leader.slot)) return res.status(404).json({ error: 'Leadership image not found.' });
  return sendImage(fileName, req, res, next);
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single('image');

adminRouter.post('/images', (req, res, next) => {
  imageUpload(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Images must be 5 MB or smaller.' : 'Only one image may be uploaded.' });
    }
    if (error) return res.status(400).json({ error: 'The image upload could not be accepted.' });
    next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPEG or PNG image.' });
  let image;
  try {
    image = inspectBrandImage(req.file.buffer, req.file.mimetype);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  const fileName = await saveBrandAsset(req.file.buffer, image);
  await safeAudit(req, 'image_uploaded', 'aboutImage', fileName, { mimeType: image.mimeType, bytes: req.file.size });
  res.status(201).json({ image: fileName, imageUrl: `/api/admin/about/images/${encodeURIComponent(fileName)}` });
});

function sendImage(fileName, req, res, next) {
  if (!getBrandAssetPath(fileName)) return res.status(404).json({ error: 'About image not found.' });
  return getBrandAsset(fileName).then((asset) => {
    if (!asset) return res.status(404).json({ error: 'About image not found.' });
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Content-Type': asset.mimeType,
    });
    return res.send(asset.buffer);
  }).catch(next);
}

adminRouter.get('/images/:filename', (req, res, next) => sendImage(req.params.filename, req, res, next));

publicRouter.get('/images/:filename', async (req, res, next) => {
  const fileName = req.params.filename;
  if (!isAssetName(fileName)) return res.status(404).json({ error: 'About image not found.' });
  const referenced = await content().findOne({
    status: 'published',
    kind: { $in: ['member', 'review', 'interview'] },
    image: fileName,
  }, { projection: { kind: 1, departmentId: 1, _id: 0 } });
  if (!referenced) return res.status(404).json({ error: 'About image not found.' });
  if (referenced.kind === 'member') {
    const department = await content().findOne({
      id: referenced.departmentId,
      kind: 'department',
      status: 'published',
    }, { projection: { _id: 1 } });
    if (!department) return res.status(404).json({ error: 'About image not found.' });
  }
  if (!await brandAssetExists(fileName)) return res.status(404).json({ error: 'About image not found.' });
  return sendImage(fileName, req, res, next);
});

module.exports = { adminRouter, publicRouter };
