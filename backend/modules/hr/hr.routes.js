'use strict';

const crypto = require('crypto');
const express = require('express');
const { getCollection, getSettings } = require('../../lib/db');
const { requireHrOrAdmin, requireAdmin } = require('../../lib/auth');
const { CACHE_PREFIX, configuredTtl, invalidateCacheByPattern, remember } = require('../../lib/cache');
const { buildCsvRow } = require('../../lib/csv');
const { deleteStoredFile } = require('../../lib/storage');
const { buildNotificationEmail, sendMail } = require('../../lib/mailer');
const { APPLICATION_STATUSES, escapeRegex, stripUnsafeText } = require('../../lib/validators');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();

router.use(requireHrOrAdmin);

function getScopeFilter(req) {
  if (req.user.role === 'admin') return {};
  const allowedIds = Array.isArray(req.assignedRoleIds) ? req.assignedRoleIds : [];
  return { positionId: { $in: allowedIds } };
}

function assertRoleScope(req, positionId) {
  if (req.user.role === 'admin') return true;
  return Array.isArray(req.assignedRoleIds) && req.assignedRoleIds.includes(positionId);
}

/**
 * List assigned recruitment campaigns/roles for the current HR/Admin user.
 */
router.get('/assignments', async (req, res) => {
  const roles = await getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray();
  const visible = req.user.role === 'admin'
    ? roles
    : roles.filter((r) => (req.assignedRoleIds || []).includes(r.id));
  res.json({ roles: visible, isFullAccess: req.user.role === 'admin' });
});

/**
 * Paginated, filtered, recruitment-scoped HR applications list.
 */
router.get('/applications', async (req, res) => {
  const scope = getScopeFilter(req);
  const search = stripUnsafeText(req.query.search, 120).toLowerCase();
  const roleFilter = stripUnsafeText(req.query.role, 64);
  const statusFilter = stripUnsafeText(req.query.status, 32);
  const academicSystem = stripUnsafeText(req.query.academicSystem, 16);
  const minScore = req.query.minScore !== undefined && req.query.minScore !== '' ? Number(req.query.minScore) : null;
  const maxScore = req.query.maxScore !== undefined && req.query.maxScore !== '' ? Number(req.query.maxScore) : null;

  const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '20', 10) || 20));
  const skip = (page - 1) * limit;

  // Enforce scope: HR cannot widen query to unassigned roles!
  if (roleFilter && !assertRoleScope(req, roleFilter)) {
    return res.status(403).json({ error: 'You are not assigned to this recruitment role.' });
  }

  const filter = { ...scope };
  if (roleFilter) filter.positionId = roleFilter;
  if (statusFilter && APPLICATION_STATUSES.includes(statusFilter)) filter.status = statusFilter;
  if (academicSystem === 'dual' || academicSystem === 'tri') filter.academicSystem = academicSystem;
  if (minScore !== null && Number.isFinite(minScore)) filter.score = { ...(filter.score || {}), $gte: minScore };
  if (maxScore !== null && Number.isFinite(maxScore)) filter.score = { ...(filter.score || {}), $lte: maxScore };
  if (search) {
    const re = escapeRegex(search);
    filter.$or = ['refId', 'fullName', 'email', 'university', 'department', 'positionTitle']
      .map((f) => ({ [f]: { $regex: re, $options: 'i' } }));
  }

  const appsCol = getCollection('applications');
  const allowedScope = req.user.role === 'admin'
    ? 'admin'
    : [...(req.assignedRoleIds || [])].sort();
  const aggregateCacheKey = `${CACHE_PREFIX}hr-aggregate:${crypto.createHash('sha256').update(JSON.stringify(allowedScope)).digest('hex')}`;
  const [roles, aggregateCounts, filteredTotal, items] = await Promise.all([
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    remember(
      aggregateCacheKey,
      configuredTtl('CACHE_TTL_HR_AGGREGATES_SEC', 30),
      async () => {
        const [scopeTotal, roleCounts, statusCounts] = await Promise.all([
          appsCol.countDocuments(scope),
          appsCol.aggregate([{ $match: scope }, { $group: { _id: '$positionId', count: { $sum: 1 } } }]).toArray(),
          appsCol.aggregate([{ $match: scope }, { $group: { _id: '$status', count: { $sum: 1 } } }]).toArray(),
        ]);
        return { scopeTotal, roleCounts, statusCounts };
      }
    ),
    appsCol.countDocuments(filter),
    appsCol
      .find(filter, { projection: { storedFileName: 0, photoFileName: 0, extraAttachments: 0, _id: 0 } })
      .sort({ submittedAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  const counts = {
    total: aggregateCounts.scopeTotal,
    byRole: {},
    byStatus: { New: 0, Shortlisted: 0, Interview: 0, Selected: 0, Rejected: 0 },
  };
  const visibleRoles = req.user.role === 'admin'
    ? roles
    : roles.filter((r) => (req.assignedRoleIds || []).includes(r.id));
  visibleRoles.forEach((r) => (counts.byRole[r.id] = 0));
  aggregateCounts.roleCounts.forEach(({ _id, count }) => { if (_id in counts.byRole) counts.byRole[_id] = count; });
  aggregateCounts.statusCounts.forEach(({ _id, count }) => { if (_id) counts.byStatus[_id] = count; });

  res.json({
    counts,
    roles: visibleRoles,
    applications: items,
    pagination: {
      page,
      limit,
      total: filteredTotal,
      totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
    },
  });
});

router.get('/applications/:refId', async (req, res) => {
  const record = await getCollection('applications').findOne(
    { refId: req.params.refId },
    { projection: { storedFileName: 0, _id: 0 } }
  );
  if (!record) return res.status(404).json({ error: 'Application not found.' });
  if (!assertRoleScope(req, record.positionId)) {
    return res.status(403).json({ error: 'Access denied. You are not assigned to this recruitment.' });
  }
  const { photoFileName, ...application } = record;
  res.json({ application: { ...application, hasApplicantPhoto: Boolean(photoFileName) } });
});

router.patch('/applications/:refId', async (req, res) => {
  const appsCol = getCollection('applications');
  const rec = await appsCol.findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });
  if (!assertRoleScope(req, rec.positionId)) {
    return res.status(403).json({ error: 'Access denied. You are not assigned to this recruitment.' });
  }

  const nowIso = new Date().toISOString();
  const changes = { reviewedBy: req.user.name, reviewedAt: nowIso };
  const pushOps = {};

  if (req.body.status !== undefined) {
    const newStatus = String(req.body.status);
    if (!APPLICATION_STATUSES.includes(newStatus)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    if (newStatus !== rec.status) {
      changes.status = newStatus;
      pushOps.statusHistory = {
        from: rec.status,
        to: newStatus,
        byUserId: req.user.id,
        byName: req.user.name,
        byRole: req.user.role,
        reason: stripUnsafeText(req.body.statusReason, 400),
        at: nowIso,
      };
    }
  }

  if (req.body.score !== undefined) {
    const val = req.body.score === '' || req.body.score === null ? null : Number(req.body.score);
    if (val !== null && (!Number.isFinite(val) || val < 0 || val > 10)) {
      return res.status(400).json({ error: 'Score must be between 0 and 10.' });
    }
    changes.score = val;
  }

  if (req.body.reviewerNotes !== undefined) {
    changes.reviewerNotes = stripUnsafeText(req.body.reviewerNotes, 2000);
  }

  const updateOp = { $set: changes };
  if (Object.keys(pushOps).length) updateOp.$push = pushOps;
  await appsCol.updateOne({ refId: req.params.refId }, updateOp);
  if (changes.status !== undefined) {
    await invalidateCacheByPattern(`${CACHE_PREFIX}hr-aggregate:*`);
  }

  await logAudit({
    action: 'hr.application_reviewed',
    targetType: 'application',
    targetId: req.params.refId,
    metadata: { status: changes.status || rec.status, score: changes.score !== undefined ? changes.score : rec.score },
    req,
  });

  const updated = await appsCol.findOne({ refId: req.params.refId }, { projection: { storedFileName: 0, _id: 0 } });
  const { photoFileName, ...safeUpdated } = updated;
  res.json({ application: { ...safeUpdated, hasApplicantPhoto: Boolean(photoFileName) } });
});

/**
 * Private HR Internal Note (never shown to applicants!).
 */
router.post('/applications/:refId/notes', async (req, res) => {
  const appsCol = getCollection('applications');
  const rec = await appsCol.findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });
  if (!assertRoleScope(req, rec.positionId)) return res.status(403).json({ error: 'Access denied.' });

  const text = stripUnsafeText(req.body.text, 2000);
  if (!text) return res.status(400).json({ error: 'Note text cannot be empty.' });

  const note = {
    id: crypto.randomUUID(),
    text,
    authorId: req.user.id,
    authorName: req.user.name,
    authorRole: req.user.role,
    createdAt: new Date().toISOString(),
  };

  await appsCol.updateOne({ refId: req.params.refId }, { $push: { internalNotes: note } });
  await logAudit({ action: 'hr.internal_note_added', targetType: 'application', targetId: req.params.refId, req });
  res.status(201).json({ note });
});

/**
 * Schedule an interview on an application.
 */
router.post('/applications/:refId/interviews', async (req, res) => {
  const appsCol = getCollection('applications');
  const rec = await appsCol.findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });
  if (!assertRoleScope(req, rec.positionId)) return res.status(403).json({ error: 'Access denied.' });

  const scheduledFor = stripUnsafeText(req.body.scheduledFor, 64);
  if (!scheduledFor || Number.isNaN(Date.parse(scheduledFor))) {
    return res.status(400).json({ error: 'Please provide a valid interview date and time.' });
  }

  const interview = {
    id: crypto.randomUUID(),
    scheduledFor,
    meetingLink: stripUnsafeText(req.body.meetingLink, 400),
    notes: stripUnsafeText(req.body.notes, 800),
    interviewerName: req.user.name,
    createdBy: req.user.id,
    createdAt: new Date().toISOString(),
  };

  const nowIso = new Date().toISOString();
  await appsCol.updateOne(
    { refId: req.params.refId },
    {
      $push: {
        interviews: interview,
        ...(rec.status !== 'Interview' ? {
          statusHistory: {
            from: rec.status,
            to: 'Interview',
            byUserId: req.user.id,
            byName: req.user.name,
            byRole: req.user.role,
            reason: `Interview scheduled for ${scheduledFor}`,
            at: nowIso,
          },
        } : {}),
      },
      ...(rec.status !== 'Interview' ? { $set: { status: 'Interview', reviewedBy: req.user.name, reviewedAt: nowIso } } : {}),
    }
  );

  await logAudit({
    action: 'hr.interview_scheduled',
    targetType: 'application',
    targetId: req.params.refId,
    metadata: { scheduledFor },
    req,
  });

  if (req.body.sendEmail) {
    const settings = await getSettings();
    const emailPayload = buildNotificationEmail({
      firstName: rec.firstName,
      title: 'Interview Scheduled',
      subject: `Interview Scheduled (${rec.refId}) — ${rec.positionTitle}`,
      messageBody: `Your interview for ${rec.positionTitle} has been scheduled for ${new Date(scheduledFor).toUTCString()}.\n${interview.meetingLink ? `Meeting Link: ${interview.meetingLink}\n` : ''}${interview.notes ? `\nNotes: ${interview.notes}` : ''}`,
      settings,
    });
    await sendMail({ to: rec.email, recipientName: rec.fullName, category: 'interview_scheduled', ...emailPayload });
  }

  res.status(201).json({ interview });
});

/**
 * Trigger applicant notification email (scoped to assigned recruitment).
 */
router.post('/applications/:refId/notify', async (req, res) => {
  const rec = await getCollection('applications').findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });
  if (!assertRoleScope(req, rec.positionId)) return res.status(403).json({ error: 'Access denied.' });

  const subject = stripUnsafeText(req.body.subject, 180);
  const message = stripUnsafeText(req.body.message, 3000);
  if (!subject || !message) return res.status(400).json({ error: 'Subject and message are required.' });

  const settings = await getSettings();
  const emailPayload = buildNotificationEmail({
    firstName: rec.firstName,
    title: 'Application Update',
    subject,
    messageBody: message,
    settings,
  });
  const result = await sendMail({
    to: rec.email,
    recipientName: rec.fullName,
    category: 'applicant_notification',
    ...emailPayload,
  });

  await logAudit({
    action: 'hr.applicant_notified',
    targetType: 'application',
    targetId: req.params.refId,
    metadata: { subject, mailStatus: result.status },
    req,
  });

  res.json({ ok: true, mailStatus: result.status });
});

router.delete('/applications/:refId', requireAdmin, async (req, res) => {
  const removed = await getCollection('applications').findOneAndDelete({ refId: req.params.refId });
  if (!removed) return res.status(404).json({ error: 'Application not found.' });
  await invalidateCacheByPattern(`${CACHE_PREFIX}hr-aggregate:*`);

  if (removed.storedFileName) deleteStoredFile(removed.storedFileName);
  if (removed.photoFileName) deleteStoredFile(removed.photoFileName);
  if (Array.isArray(removed.extraAttachments)) {
    removed.extraAttachments.forEach((a) => deleteStoredFile(a.storedFileName));
  }

  await logAudit({
    action: 'admin.application_deleted',
    targetType: 'application',
    targetId: req.params.refId,
    metadata: { positionId: removed.positionId },
    req,
  });

  res.json({ ok: true });
});

/**
 * Formula-injection-safe, HR-assignment-scoped CSV export with audit logging.
 */
router.get('/export.csv', async (req, res) => {
  const scope = getScopeFilter(req);
  const roleFilter = stripUnsafeText(req.query.role, 64);
  if (roleFilter && !assertRoleScope(req, roleFilter)) {
    return res.status(403).json({ error: 'You are not assigned to export this recruitment role.' });
  }
  const filter = roleFilter ? { ...scope, positionId: roleFilter } : scope;
  const maxRows = Math.min(5000, Math.max(1, Number.parseInt(req.query.limit || '2000', 10) || 2000));

  const applications = await getCollection('applications')
    .find(filter, { projection: { storedFileName: 0, photoFileName: 0, internalNotes: 0, _id: 0 } })
    .sort({ submittedAt: -1 })
    .limit(maxRows)
    .toArray();

  const answerKeys = new Set();
  applications.forEach((a) => Object.keys(a.answers || {}).forEach((k) => answerKeys.add(k)));

  const headers = [
    'Reference ID', 'Submitted At', 'Status', 'Score (0-10)', 'Reviewer Notes',
    'Position', 'Form Version', 'Full Name', 'Email', 'Phone', 'Location', 'University',
    'Department', 'Academic System', 'Study Year', 'Semester', 'LinkedIn', 'GitHub',
    'Portfolio', 'Referral Source', 'CV Filename', 'Additional Comments',
    ...Array.from(answerKeys),
  ];

  const rows = [
    buildCsvRow(headers),
    ...applications.map((a) =>
      buildCsvRow(
        headers.map((h) => {
          const map = {
            'Reference ID': a.refId,
            'Submitted At': a.submittedAt,
            Status: a.status,
            'Score (0-10)': a.score ?? '',
            'Reviewer Notes': a.reviewerNotes,
            Position: a.positionTitle,
            'Form Version': a.formVersion || 1,
            'Full Name': a.fullName,
            Email: a.email,
            Phone: a.phone,
            Location: a.location,
            University: a.university,
            Department: a.department,
            'Academic System': a.academicSystemLabel,
            'Study Year': a.studyYear,
            Semester: a.semester,
            LinkedIn: a.linkedinUrl,
            GitHub: a.githubUrl,
            Portfolio: a.portfolioUrl,
            'Referral Source': a.referralSource,
            'CV Filename': a.cvFileName,
            'Additional Comments': a.comments,
          };
          return h in map ? map[h] : a.answers?.[h] ?? '';
        })
      )
    ),
  ];

  await logAudit({
    action: 'hr.csv_exported',
    targetType: 'export',
    targetId: roleFilter || 'all_assigned',
    metadata: { rowCount: applications.length },
    req,
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', 'attachment; filename="M-Square-Devs-Internship-Applications-2026.csv"');
  res.send(rows.join('\n'));
});

module.exports = router;
