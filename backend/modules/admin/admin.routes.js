'use strict';

const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const logger = require('../../lib/logger');
const {
  BRAND_ASSET_SLOTS,
  inspectBrandImage,
  removeBrandAsset,
  saveBrandAsset,
} = require('../../lib/brandAssets');
const {
  getCollection,
  getSettings,
  setSettings,
  getSmtp,
  getSmtpMetadata,
  setSmtp,
  computeEffectiveRoleState,
} = require('../../lib/db');
const {
  requireAdmin,
  sanitizeUser,
  revokeAllUserSessions,
  revokeSessionById,
} = require('../../lib/auth');
const { isSmtpConfigured, sendMailDirect, buildNotificationEmail, sendMail } = require('../../lib/mailer');
const { CACHE_PREFIX, getCacheStats, invalidateCacheByPattern } = require('../../lib/cache');
const { z, isValidEmail, CAMPAIGN_STATUSES, stripUnsafeText } = require('../../lib/validators');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();
const brandImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single('image');

router.use(requireAdmin);

router.get('/cache/stats', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getCacheStats());
});

router.post('/brand-assets/:slot', (req, res, next) => {
  if (!BRAND_ASSET_SLOTS.has(req.params.slot)) {
    return res.status(404).json({ error: 'Brand asset slot not found.' });
  }
  brandImageUpload(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      const error = err.code === 'LIMIT_FILE_SIZE'
        ? 'Images must be 5 MB or smaller.'
        : 'Only one image may be uploaded at a time.';
      return res.status(400).json({ error });
    }
    if (err) return res.status(400).json({ error: 'The image upload could not be accepted.' });
    next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPEG or PNG image.' });

  let image;
  try {
    image = inspectBrandImage(req.file.buffer, req.file.mimetype);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const slot = req.params.slot;
  const before = await getSettings();
  const previousFile = before.brandAssets?.[slot];
  const fileName = await saveBrandAsset(req.file.buffer, image);
  try {
    await getCollection('settings').updateOne(
      { _id: 'site' },
      { $set: { [`brandAssets.${slot}`]: fileName } },
      { upsert: true }
    );
  } catch (err) {
    try {
      await removeBrandAsset(fileName);
    } catch (cleanupErr) {
      logger.warn('Could not remove an unregistered brand image after a failed settings update', { error: cleanupErr.message });
    }
    throw err;
  }

  const settings = await getSettings();
  if (previousFile && !Object.values(settings.brandAssets || {}).includes(previousFile)) {
    try {
      await removeBrandAsset(previousFile);
    } catch (err) {
      logger.warn('Could not remove a replaced brand image', { error: err.message });
    }
  }
  await logAudit({
    action: 'admin.brand_asset_uploaded',
    targetType: 'brandAsset',
    targetId: slot,
    metadata: { mimeType: image.mimeType, bytes: req.file.size },
    req,
  });
  if (slot === 'chairman' || slot === 'viceChairman') {
    await logAudit({
      action: previousFile ? 'admin.about.image_replaced' : 'admin.about.image_uploaded',
      targetType: 'leadership',
      targetId: slot,
      metadata: { mimeType: image.mimeType, bytes: req.file.size },
      req,
    });
  }
  res.status(201).json({
    slot,
    brandAssets: settings.brandAssets || {},
    assetUrl: `/api/brand-assets/${slot}`,
    message: 'Brand image uploaded and applied.',
  });
});

router.delete('/brand-assets/:slot', async (req, res) => {
  const slot = req.params.slot;
  if (!BRAND_ASSET_SLOTS.has(slot)) return res.status(404).json({ error: 'Brand asset slot not found.' });
  if (slot === 'chairman' || slot === 'viceChairman') {
    const publishedLeader = await getCollection('aboutContent').findOne({ kind: 'leadership', slot, status: 'published' });
    if (publishedLeader) {
      return res.status(409).json({ error: 'Unpublish the leadership profile before removing its portrait.' });
    }
  }

  const before = await getSettings();
  const previousFile = before.brandAssets?.[slot];
  await getCollection('settings').updateOne(
    { _id: 'site' },
    { $unset: { [`brandAssets.${slot}`]: '' } },
    { upsert: true }
  );
  const settings = await getSettings();
  if (previousFile && !Object.values(settings.brandAssets || {}).includes(previousFile)) {
    try {
      await removeBrandAsset(previousFile);
    } catch (err) {
      logger.warn('Could not remove a cleared brand image', { error: err.message });
    }
  }
  await logAudit({
    action: 'admin.brand_asset_cleared',
    targetType: 'brandAsset',
    targetId: slot,
    req,
  });
  if ((slot === 'chairman' || slot === 'viceChairman') && previousFile) {
    await logAudit({
      action: 'admin.about.image_removed',
      targetType: 'leadership',
      targetId: slot,
      metadata: {},
      req,
    });
  }
  res.json({
    slot,
    brandAssets: settings.brandAssets || {},
    assetUrl: `/api/brand-assets/${slot}`,
    message: slot === 'logo' || slot === 'banner' ? 'The default brand image is restored.' : 'The leadership photo was removed.',
  });
});

router.get('/overview', async (_req, res) => {
  const applications = getCollection('applications');
  const users = getCollection('users');
  const outbox = getCollection('outbox');

  const [
    roles, totalUsers, verifiedUsers, suspendedUsers, hrStaffCount, adminCount,
    totalApplications, pendingReviews, shortlisted, emailsSent, roleCounts,
    statusCounts, smtp, settings, auditCount, activeSessions,
  ] = await Promise.all([
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    users.countDocuments(),
    users.countDocuments({ verified: true }),
    users.countDocuments({ suspended: true }),
    users.countDocuments({ role: 'hr' }),
    users.countDocuments({ role: 'admin' }),
    applications.countDocuments(),
    applications.countDocuments({ status: 'New' }),
    applications.countDocuments({ status: { $in: ['Shortlisted', 'Interview', 'Selected'] } }),
    outbox.countDocuments({ status: 'sent_smtp' }),
    applications.aggregate([{ $group: { _id: '$positionId', count: { $sum: 1 } } }]).toArray(),
    applications.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray(),
    getSmtp(),
    getSettings(),
    getCollection('auditLogs').countDocuments(),
    getCollection('sessions').countDocuments({ expiresAt: { $gt: Date.now() } }),
  ]);

  const byRole = {};
  roles.forEach((r) => (byRole[r.id] = 0));
  roleCounts.forEach(({ _id, count }) => (byRole[_id] = count));

  const byStatus = { New: 0, Shortlisted: 0, Interview: 0, Selected: 0, Rejected: 0 };
  statusCounts.forEach(({ _id, count }) => { if (_id) byStatus[_id] = count; });

  res.json({
    totalUsers,
    verifiedUsers,
    suspendedUsers,
    hrStaffCount,
    adminCount,
    totalApplications,
    pendingReviews,
    shortlisted,
    emailsSent,
    auditCount,
    activeSessions,
    emailConfigured: isSmtpConfigured(smtp),
    applicationsOpen: Boolean(settings.applicationsOpen),
    byRole,
    byStatus,
  });
});

// ---------------------------------------------------------------------------
// Users, Suspension, & HR Assignment Management
// ---------------------------------------------------------------------------
router.get('/users', async (_req, res) => {
  const [users, assignments] = await Promise.all([
    getCollection('users').find({}, { projection: { _id: 0, passwordHash: 0, mfaSecretEncrypted: 0, mfaBackupCodeHashes: 0, mfaPendingSecretEncrypted: 0, mfaPendingBackupHashes: 0 } }).toArray(),
    getCollection('hrAssignments').find({}, { projection: { _id: 0 } }).toArray(),
  ]);

  const assignMap = new Map();
  for (const a of assignments) {
    if (!assignMap.has(a.userId)) assignMap.set(a.userId, []);
    assignMap.get(a.userId).push(a.roleId);
  }

  res.json({
    users: users.map((u) => sanitizeUser(u, assignMap.get(u.id) || [])),
  });
});

router.patch('/users/:id', async (req, res) => {
  const users = getCollection('users');
  const target = await users.findOne({ id: req.params.id });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const changes = {};
  if (req.body.role !== undefined) {
    if (!['user', 'hr', 'admin'].includes(req.body.role)) {
      return res.status(400).json({ error: 'Invalid role. Must be user, hr, or admin.' });
    }
    if (target.id === req.user.id && req.body.role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove your own Admin role.' });
    }
    if (target.role === 'admin' && req.body.role !== 'admin') {
      const otherAdmins = await users.countDocuments({ role: 'admin', suspended: { $ne: true }, id: { $ne: target.id } });
      if (otherAdmins === 0) {
        return res.status(400).json({ error: 'Cannot demote the only active Administrator account.' });
      }
    }
    changes.role = req.body.role;
  }

  if (req.body.verified !== undefined) {
    changes.verified = Boolean(req.body.verified);
  }

  if (req.body.suspended !== undefined) {
    const suspend = Boolean(req.body.suspended);
    if (suspend && target.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot suspend your own active Admin account.' });
    }
    if (suspend && target.role === 'admin') {
      const otherAdmins = await users.countDocuments({ role: 'admin', suspended: { $ne: true }, id: { $ne: target.id } });
      if (otherAdmins === 0) {
        return res.status(400).json({ error: 'Cannot suspend the only active Administrator account.' });
      }
    }
    changes.suspended = suspend;
    changes.suspendedReason = suspend ? stripUnsafeText(req.body.suspendedReason, 400) : '';
  }

  if (Object.keys(changes).length) {
    await users.updateOne({ id: req.params.id }, { $set: changes });
    if (changes.suspended === true || changes.role !== undefined) {
      await revokeAllUserSessions(target.id);
    }
    await logAudit({
      action: 'admin.user_updated',
      targetType: 'user',
      targetId: target.id,
      metadata: changes,
      req,
    });
  }

  const assigned = await getCollection('hrAssignments').find({ userId: target.id }, { projection: { roleId: 1, _id: 0 } }).toArray();
  res.json({ user: sanitizeUser({ ...target, ...changes }, assigned.map((a) => a.roleId)) });
});

/**
 * Assign/replace the list of recruitment roles an HR member is allowed to access.
 */
router.put('/users/:id/assignments', async (req, res) => {
  const target = await getCollection('users').findOne({ id: req.params.id });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const roleIds = Array.isArray(req.body.roleIds)
    ? [...new Set(req.body.roleIds.map((x) => stripUnsafeText(x, 64)).filter(Boolean))]
    : [];

  const existingRoles = await getCollection('roles').find({ id: { $in: roleIds } }, { projection: { id: 1 } }).toArray();
  const validRoleIds = existingRoles.map((r) => r.id);

  const col = getCollection('hrAssignments');
  await col.deleteMany({ userId: target.id });
  if (validRoleIds.length) {
    const now = new Date().toISOString();
    await col.insertMany(
      validRoleIds.map((roleId) => ({
        _id: `${target.id}:${roleId}`,
        userId: target.id,
        roleId,
        assignedBy: req.user.id,
        assignedByName: req.user.name,
        assignedAt: now,
      }))
    );
  }

  await logAudit({
    action: 'admin.hr_assignments_updated',
    targetType: 'user',
    targetId: target.id,
    metadata: { roleIds: validRoleIds },
    req,
  });

  res.json({ userId: target.id, assignedRoleIds: validRoleIds, message: 'HR recruitment assignments updated.' });
});

router.delete('/users/:id', async (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own active Admin account.' });
  }
  const target = await getCollection('users').findOne({ id: req.params.id });
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'admin') {
    const otherAdmins = await getCollection('users').countDocuments({ role: 'admin', suspended: { $ne: true }, id: { $ne: target.id } });
    if (otherAdmins === 0) {
      return res.status(400).json({ error: 'Cannot delete the only active Administrator account.' });
    }
  }

  await getCollection('users').deleteOne({ id: target.id });
  await getCollection('sessions').deleteMany({ userId: target.id });
  await getCollection('hrAssignments').deleteMany({ userId: target.id });
  await logAudit({ action: 'admin.user_deleted', targetType: 'user', targetId: target.id, metadata: { email: target.email }, req });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Active Session Management
// ---------------------------------------------------------------------------
router.get('/sessions', async (_req, res) => {
  const [sessions, users] = await Promise.all([
    getCollection('sessions').find({ expiresAt: { $gt: Date.now() } }, { projection: { _id: 0, tokenHash: 0 } }).sort({ lastActiveAt: -1 }).toArray(),
    getCollection('users').find({}, { projection: { id: 1, name: 1, email: 1, role: 1, _id: 0 } }).toArray(),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u]));
  res.json({
    sessions: sessions.map((s) => ({
      ...s,
      user: userMap.get(s.userId) || null,
    })),
  });
});

router.delete('/sessions/:id', async (req, res) => {
  const removed = await revokeSessionById(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Session not found.' });
  await logAudit({ action: 'admin.session_revoked', targetType: 'session', targetId: req.params.id, req });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Site Settings & Email Templates
// ---------------------------------------------------------------------------
router.put('/settings', async (req, res) => {
  const settings = await getSettings();
  const allowed = [
    'companyName', 'tagline', 'recruitmentTitle', 'officialEmail', 'supportEmail',
    'location', 'recruitmentType', 'internshipType', 'internshipDuration',
    'weeklyCommitment', 'targetApplicants', 'applicationsOpen', 'announcementBanner',
    'unpaidNotice', 'aboutSummary', 'chairmanMessage', 'managingDirectorMessage',
    'aboutMission', 'aboutVision', 'confirmationMessage', 'mfaRequiredForPrivileged',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      if (key === 'applicationsOpen' || key === 'mfaRequiredForPrivileged') {
        settings[key] = Boolean(req.body[key]);
      } else {
        settings[key] = stripUnsafeText(req.body[key], 4000);
      }
    }
  }
  if (req.body.emailTemplates && typeof req.body.emailTemplates === 'object') {
    settings.emailTemplates = {
      statusUpdateSubject: stripUnsafeText(req.body.emailTemplates.statusUpdateSubject, 200),
      statusUpdateBody: stripUnsafeText(req.body.emailTemplates.statusUpdateBody, 3000),
    };
  }
  await setSettings(settings);
  await invalidateCacheByPattern(`${CACHE_PREFIX}public-config:*`);
  await logAudit({ action: 'admin.settings_updated', targetType: 'settings', targetId: 'site', req });
  res.json({ settings, message: 'Site settings saved and applied live.' });
});

// ---------------------------------------------------------------------------
// Recruitment Campaign & Role Management
// ---------------------------------------------------------------------------
router.get('/roles', async (_req, res) => {
  const roles = await getCollection('roles')
    .find({}, { projection: { _id: 0 } })
    .sort({ sortOrder: 1 })
    .toArray();
  res.json({
    roles: roles.map((role) => ({
      ...role,
      ...computeEffectiveRoleState(role),
    })),
  });
});

const createRoleSchema = z.object({
  title: z.string().trim().min(1).max(160),
  sectionCode: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9_-]+$/),
  shortDesc: z.string().trim().max(500).optional().default(''),
  overview: z.string().trim().max(4000).optional().default(''),
}).strict();

router.post('/roles', async (req, res) => {
  const parsed = createRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Enter a role title and a valid section code (letters, numbers, hyphens, or underscores).',
    });
  }

  const roles = getCollection('roles');
  const sectionCode = parsed.data.sectionCode.toUpperCase();
  if (await roles.findOne({ sectionCode }, { projection: { _id: 1 } })) {
    return res.status(409).json({ error: 'That section code is already in use.' });
  }

  const slug = parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'position';
  const id = `${slug}-${crypto.randomUUID().slice(0, 8)}`;
  const [settings, lastRole] = await Promise.all([
    getSettings(),
    roles.findOne({}, { projection: { sortOrder: 1 }, sort: { sortOrder: -1 } }),
  ]);
  const now = new Date().toISOString();
  const role = {
    _id: id,
    id,
    sectionCode,
    title: stripUnsafeText(parsed.data.title, 160),
    shortDesc: stripUnsafeText(parsed.data.shortDesc, 500),
    overview: stripUnsafeText(parsed.data.overview, 4000),
    open: false,
    status: 'draft',
    openAt: null,
    closeAt: null,
    campaignName: stripUnsafeText(settings.recruitmentTitle || 'Internship Recruitment 2026', 200),
    activeFormVersion: 1,
    requirements: [],
    preferredSkills: [],
    responsibilities: [],
    tools: [],
    outcomes: [],
    sortOrder: Number.isFinite(lastRole?.sortOrder) ? lastRole.sortOrder + 1 : await roles.countDocuments(),
    createdAt: now,
    updatedAt: now,
  };
  await roles.insertOne(role);
  await invalidateCacheByPattern(`${CACHE_PREFIX}public-config:*`);
  await logAudit({
    action: 'admin.role_created',
    targetType: 'role',
    targetId: role.id,
    metadata: { sectionCode, status: role.status },
    req,
  });

  const { isOpen, effectiveStatus } = computeEffectiveRoleState(role);
  const { _id, ...safeRole } = role;
  res.status(201).json({
    role: { ...safeRole, isOpen, effectiveStatus },
    message: `${role.title} created as a draft. Add its application questions in Dynamic Form Builder.`,
  });
});

router.put('/roles/:id', async (req, res) => {
  const roles = getCollection('roles');
  const role = await roles.findOne({ id: req.params.id }, { projection: { _id: 0 } });
  if (!role) return res.status(404).json({ error: 'Role not found.' });

  const strFields = ['title', 'shortDesc', 'overview', 'campaignName'];
  for (const f of strFields) {
    if (req.body[f] !== undefined) role[f] = stripUnsafeText(req.body[f], 2000);
  }
  if (req.body.status !== undefined) {
    if (!CAMPAIGN_STATUSES.includes(req.body.status)) {
      return res.status(400).json({ error: `Status must be one of: ${CAMPAIGN_STATUSES.join(', ')}` });
    }
    role.status = req.body.status;
    role.open = req.body.status === 'published';
  } else if (req.body.open !== undefined) {
    role.open = Boolean(req.body.open);
    role.status = role.open ? 'published' : 'closed';
  }
  if (req.body.openAt !== undefined) {
    role.openAt = req.body.openAt ? stripUnsafeText(req.body.openAt, 64) : null;
  }
  if (req.body.closeAt !== undefined) {
    role.closeAt = req.body.closeAt ? stripUnsafeText(req.body.closeAt, 64) : null;
  }

  const listFields = ['requirements', 'preferredSkills', 'responsibilities', 'tools', 'outcomes'];
  for (const f of listFields) {
    if (Array.isArray(req.body[f])) {
      role[f] = req.body[f].map((x) => stripUnsafeText(x, 400)).filter(Boolean).slice(0, 40);
    }
  }

  await roles.updateOne({ id: req.params.id }, { $set: role });
  await invalidateCacheByPattern(`${CACHE_PREFIX}public-config:*`);
  await logAudit({
    action: 'admin.role_updated',
    targetType: 'role',
    targetId: role.id,
    metadata: { status: role.status, openAt: role.openAt, closeAt: role.closeAt },
    req,
  });

  const { isOpen, effectiveStatus } = computeEffectiveRoleState(role);
  res.json({
    role: { ...role, isOpen, effectiveStatus },
    message: `${role.title} updated live.`,
  });
});

// ---------------------------------------------------------------------------
// Encrypted SMTP Configuration & Redacted Outbox
// ---------------------------------------------------------------------------
router.get('/smtp', async (_req, res) => {
  const [meta, smtp, settings] = await Promise.all([getSmtpMetadata(), getSmtp(), getSettings()]);
  res.json({
    ...meta,
    fromEmail: meta.fromEmail || settings.supportEmail,
    emailConfigured: isSmtpConfigured(smtp),
  });
});

router.put('/smtp', async (req, res) => {
  const settings = await getSettings();
  await setSmtp({
    enabled: Boolean(req.body.enabled),
    host: req.body.host,
    port: req.body.port,
    secure: req.body.secure,
    user: req.body.user,
    pass: req.body.pass || '',
    fromName: req.body.fromName || 'M-Square Devs Recruitment',
    fromEmail: req.body.fromEmail || settings.supportEmail,
  });

  const smtp = await getSmtp();
  await logAudit({ action: 'admin.smtp_updated', targetType: 'smtp', targetId: 'config', metadata: { enabled: smtp.enabled, host: smtp.host }, req });
  res.json({
    ok: true,
    emailConfigured: isSmtpConfigured(smtp),
    message: isSmtpConfigured(smtp)
      ? 'SMTP credentials encrypted (AES-256-GCM) and active.'
      : 'SMTP settings saved (encrypted) but incomplete.',
  });
});

router.post('/smtp/test', async (req, res) => {
  const to = String(req.body.to || req.user.email).trim();
  if (!isValidEmail(to)) return res.status(400).json({ error: 'Enter a valid test recipient email.' });

  const mailResult = await sendMailDirect({
    to,
    recipientName: req.user.name,
    category: 'test',
    subject: 'M-Square Devs SMTP Test Email',
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;padding:24px;background:#f4f7fc;"><div style="max-width:520px;margin:auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #cbd5e1;"><div style="background:#0b1f3a;color:#22d3ee;padding:18px 24px;font-weight:700;">M-Square Devs — SMTP Connection Test</div><div style="padding:20px 24px;color:#334155;"><p>Hi <strong>${req.user.firstName}</strong>,</p><p>Your M-Square Devs email system is working properly!</p></div></div></div>`,
    text: `Hi ${req.user.firstName}, your M-Square Devs SMTP test succeeded.`,
  });

  if (mailResult.status !== 'sent_smtp') {
    return res.status(mailResult.status === 'not_configured' ? 503 : 502).json(mailResult);
  }
  res.json(mailResult);
});

router.get('/outbox', async (_req, res) => {
  const list = await getCollection('outbox')
    .find({}, { projection: { html: 0, _id: 0 } })
    .sort({ sentAt: -1 })
    .limit(200)
    .toArray();
  res.json({ emails: list });
});

router.get('/outbox/:id', async (req, res) => {
  const email = await getCollection('outbox').findOne({ id: req.params.id }, { projection: { _id: 0 } });
  if (!email) return res.status(404).json({ error: 'Email not found.' });
  if (email.redacted || ['otp_verification', 'password_reset', 'mfa_code'].includes(email.category)) {
    const { html, ...safeMeta } = email;
    return res.json({ email: { ...safeMeta, html: '', redacted: true } });
  }
  res.json({ email });
});

// ---------------------------------------------------------------------------
// Privacy deletion-request review
// ---------------------------------------------------------------------------
router.get('/deletion-requests', async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '30', 10) || 30));
  const status = stripUnsafeText(req.query.status, 40);
  const filter = status ? { status } : {};
  const col = getCollection('deletionRequests');
  const [total, requests] = await Promise.all([
    col.countDocuments(filter),
    col.find(filter, { projection: { _id: 0 } })
      .sort({ submittedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  const userIds = [...new Set(requests.map((item) => item.userId))];
  const users = userIds.length
    ? await getCollection('users').find({ id: { $in: userIds } }, { projection: { id: 1, name: 1, email: 1, _id: 0 } }).toArray()
    : [];
  const userMap = new Map(users.map((user) => [user.id, user]));

  res.json({
    requests: requests.map((item) => ({
      ...item,
      requester: userMap.get(item.userId) || null,
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

router.patch('/deletion-requests/:id', async (req, res) => {
  const decision = String(req.body.decision || '');
  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be approve or reject.' });
  }
  const reason = stripUnsafeText(req.body.reason, 1000);
  if (decision === 'reject' && !reason) {
    return res.status(400).json({ error: 'A reason is required when rejecting a request.' });
  }

  const requests = getCollection('deletionRequests');
  const request = await requests.findOne({ id: req.params.id });
  if (!request) return res.status(404).json({ error: 'Deletion request not found.' });
  if (request.status !== 'pending') {
    return res.status(409).json({ error: 'This deletion request has already been reviewed.' });
  }

  const now = new Date().toISOString();
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const executionState = decision === 'approve' ? 'blocked_pending_retention_policy' : '';
  const update = await requests.updateOne(
    { id: request.id, status: 'pending', active: true },
    {
      $set: {
        status,
        executionState,
        active: decision === 'approve',
        decisionAt: now,
        decisionBy: req.user.id,
        decisionReason: reason || 'Approved for review; no data was deleted.',
        updatedAt: now,
      },
    }
  );
  if (update.modifiedCount !== 1) {
    return res.status(409).json({ error: 'This deletion request has already been reviewed.' });
  }

  await logAudit({
    action: 'privacy.deletion_reviewed',
    targetType: 'deletionRequest',
    targetId: request.id,
    metadata: { decision: status, executionState },
    req,
  });

  const applicant = await getCollection('users').findOne({ id: request.userId });
  let mailStatus = 'not_sent';
  if (applicant) {
    const settings = await getSettings();
    const emailPayload = buildNotificationEmail({
      firstName: applicant.firstName,
      title: decision === 'approve' ? 'Deletion Request Approved' : 'Deletion Request Update',
      subject: `M-Square Devs — Deletion Request ${decision === 'approve' ? 'Approved' : 'Reviewed'}`,
      messageBody: decision === 'approve'
        ? `Your deletion request (${request.id}) was approved for review. Data erasure is paused until the organization confirms its applicable retention requirements. No data has been deleted. Please contact support if you need more information.`
        : `Your deletion request (${request.id}) was not approved. Reason: ${reason}`,
      settings,
    });
    const result = await sendMail({
      to: applicant.email,
      recipientName: applicant.name,
      category: 'deletion_request_status',
      ...emailPayload,
    });
    mailStatus = result.status;
  }

  const updated = await requests.findOne({ id: request.id }, { projection: { _id: 0, userId: 0 } });
  const mailQueued = mailStatus === 'sent_smtp' || mailStatus === 'queued';
  res.json({
    request: updated,
    mailStatus,
    message: decision === 'approve'
      ? `Request approved. Erasure remains paused until the retention policy is confirmed.${mailQueued ? ' The applicant notification was sent or queued.' : ' The applicant notification could not be sent.'}`
      : `Request rejected.${mailQueued ? ' The applicant notification was sent or queued.' : ' The applicant notification could not be sent.'}`,
  });
});

// ---------------------------------------------------------------------------
// Audit Log Viewer (Paginated)
// ---------------------------------------------------------------------------
router.get('/audit-logs', async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '30', 10) || 30));
  const actionFilter = stripUnsafeText(req.query.action, 80);
  const filter = actionFilter ? { action: actionFilter } : {};

  const col = getCollection('auditLogs');
  const [total, logs] = await Promise.all([
    col.countDocuments(filter),
    col.find(filter, { projection: { _id: 0 } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
  ]);

  res.json({
    logs,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

module.exports = router;
