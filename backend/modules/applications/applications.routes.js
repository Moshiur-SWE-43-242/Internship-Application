'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream');
const express = require('express');
const multer = require('multer');
const { inspectBrandImage } = require('../../lib/brandAssets');

const {
  getCollection,
  getSettings,
  getSmtp,
  runWithOptionalTransaction,
  computeEffectiveRoleState,
} = require('../../lib/db');
const { requireVerified, requireAuth } = require('../../lib/auth');
const { CACHE_PREFIX, invalidateCacheByPattern } = require('../../lib/cache');
const { isSmtpConfigured, buildApplicationReceivedEmail, sendMail } = require('../../lib/mailer');
const {
  UPLOAD_DIR,
  ensureUploadDir,
  generateStoredFileName,
  resolveSafePath,
  safeUnlink,
  compressPdfIfSmaller,
  createSignedDownloadToken,
  verifySignedDownloadToken,
  sanitizeDownloadFilename,
} = require('../../lib/storage');
const { scanUploadedPdf } = require('../../lib/malwareScanner');
const {
  isValidEmail,
  isValidHttpUrl,
  stripUnsafeText,
  validateDynamicAnswers,
} = require('../../lib/validators');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();
const MAX_PDF_BYTES = Number(process.env.MAX_PDF_BYTES) || 10 * 1024 * 1024;
const MAX_APPLICANT_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SEC = Number(process.env.SIGNED_URL_TTL_SEC) || 120;

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDir();
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const extension = file.fieldname === 'applicantPhoto'
      ? (file.mimetype === 'image/png' ? 'png' : 'jpg')
      : 'pdf';
    cb(null, generateStoredFileName(extension));
  },
});

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: { fileSize: Math.max(MAX_PDF_BYTES, MAX_APPLICANT_PHOTO_BYTES), files: 3 },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'applicantPhoto') {
      const extensionOk = /\.(?:jpe?g|png)$/i.test(file.originalname || '');
      const mimeOk = file.mimetype === 'image/jpeg' || file.mimetype === 'image/png';
      if (!extensionOk || !mimeOk) return cb(new Error('Applicant photo must be a JPEG or PNG image.'));
      return cb(null, true);
    }
    const extOk = /\.pdf$/i.test(file.originalname || '');
    const mimeOk = !file.mimetype || file.mimetype === 'application/pdf';
    if (!extOk || !mimeOk) return cb(new Error('Only PDF files (.pdf) are accepted.'));
    cb(null, true);
  },
});

function generateRefId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[crypto.randomInt(0, chars.length)];
  return `MSD-2026-${suffix}`;
}

function extractFirstName(fullName) {
  return stripUnsafeText(fullName, 120).replace(/\s+/g, ' ').split(' ')[0] || 'Applicant';
}

function canUserAccessApplication(req, rec) {
  if (!req.user) return false;
  if (req.user.role === 'admin') return true;
  if (req.user.role === 'hr') {
    return Array.isArray(req.assignedRoleIds) && req.assignedRoleIds.includes(rec.positionId);
  }
  return req.user.verified && rec.userId === req.user.id;
}

router.post('/', requireVerified, async (req, res, next) => {
  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured. The administrator must configure SMTP before applications can be submitted.' });
  }

  uploadMiddleware.any()(req, res, (err) => {
    if (err) return next(err);

    const uploadedFiles = Array.isArray(req.files) ? req.files : [];
    const cleanupAll = () => uploadedFiles.forEach((f) => safeUnlink(f.path));

    Promise.resolve().then(async () => {
      if (!settings.applicationsOpen) {
        cleanupAll();
        return res.status(403).json({ error: 'Applications are currently closed by the administrator.' });
      }

      const cvFiles = uploadedFiles.filter((file) => file.fieldname === 'cv');
      if (cvFiles.length !== 1) {
        cleanupAll();
        return res.status(400).json({ error: 'Please upload exactly one CV/Resume in PDF format.' });
      }
      const cvFile = cvFiles[0];
      if (uploadedFiles.some((file) => file.fieldname !== 'applicantPhoto' && file.size > MAX_PDF_BYTES)) {
        cleanupAll();
        return res.status(400).json({ error: `Each PDF file must be ${Math.ceil(MAX_PDF_BYTES / (1024 * 1024))} MB or smaller.` });
      }
      const applicantPhotos = uploadedFiles.filter((file) => file.fieldname === 'applicantPhoto');
      if (applicantPhotos.length !== 1) {
        cleanupAll();
        return res.status(400).json({ error: 'Please upload one recent formal photo in JPEG or PNG format.' });
      }
      const applicantPhoto = applicantPhotos[0];
      if (applicantPhoto.size > MAX_APPLICANT_PHOTO_BYTES) {
        cleanupAll();
        return res.status(400).json({ error: 'Applicant photo must be 5 MB or smaller.' });
      }

      let applicantPhotoInfo;
      for (const file of uploadedFiles) {
        if (file.fieldname === 'applicantPhoto') {
          try {
            const photoBuffer = await fs.promises.readFile(file.path);
            applicantPhotoInfo = inspectBrandImage(photoBuffer, file.mimetype);
          } catch (error) {
            cleanupAll();
            return res.status(400).json({ error: error.message || 'Applicant photo is invalid.' });
          }
          continue;
        }
        const scan = await scanUploadedPdf(file.path);
        if (!scan.clean) {
          cleanupAll();
          return res.status(400).json({ error: scan.reason || 'Uploaded PDF failed security checks.' });
        }
      }
      if (!applicantPhotoInfo) {
        cleanupAll();
        return res.status(400).json({ error: 'Applicant photo is invalid.' });
      }

      const cvStorage = await compressPdfIfSmaller(cvFile.path);
      cvFile.path = cvStorage.filePath;
      cvFile.filename = cvStorage.fileName;

      let payload;
      try {
        payload = JSON.parse(req.body.payload || '{}');
      } catch {
        cleanupAll();
        return res.status(400).json({ error: 'Invalid application payload.' });
      }

      const positionId = stripUnsafeText(payload.positionId, 64);
      const roleSpec = await getCollection('roles').findOne({ id: positionId }, { projection: { _id: 0 } });
      if (!roleSpec) {
        cleanupAll();
        return res.status(400).json({ error: 'Selected internship role was not found.' });
      }

      const { isOpen, effectiveStatus } = computeEffectiveRoleState(roleSpec);
      if (!isOpen) {
        cleanupAll();
        return res.status(400).json({ error: `${roleSpec.title} is currently ${effectiveStatus} and not accepting applications.` });
      }

      if (payload.declarationsAccepted !== true) {
        cleanupAll();
        return res.status(400).json({ error: 'All 5 declaration statements must be confirmed.' });
      }

      // Prevent duplicate applications for the same user + position before inserting
      const appsCol = getCollection('applications');
      const duplicate = await appsCol.findOne({ userId: req.user.id, positionId: roleSpec.id }, { projection: { refId: 1 } });
      if (duplicate) {
        cleanupAll();
        return res.status(409).json({
          error: `You have already applied for ${roleSpec.title} (Ref: ${duplicate.refId}).`,
        });
      }

      // Academic dual / tri validation
      const academicSystem = String(payload.academicSystem || '');
      if (!['dual', 'tri'].includes(academicSystem)) {
        cleanupAll();
        return res.status(400).json({ error: 'Select either the dual- or tri-semester academic system.' });
      }
      const studyYear = stripUnsafeText(payload.studyYear, 50);
      const semester = stripUnsafeText(payload.semester, 50);
      const yearOptions = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
      const otherStudyOptions = ['Fresh Graduate', 'Master’s Student', 'Self-Taught / Other'];
      if (![...yearOptions, ...otherStudyOptions].includes(studyYear)) {
        cleanupAll();
        return res.status(400).json({ error: 'Select a valid current study year or applicant category.' });
      }
      const semMatch = semester.match(/^Semester ([1-9]|1[0-2]) \(Year ([1-4])\)$/);
      const maxSem = academicSystem === 'tri' ? 12 : 8;
      const perYear = academicSystem === 'tri' ? 3 : 2;
      if (semester && (!semMatch || Number(semMatch[1]) > maxSem)) {
        cleanupAll();
        return res.status(400).json({ error: `Select a valid semester from 1 to ${maxSem}.` });
      }
      if (semMatch) {
        const semYear = Math.ceil(Number(semMatch[1]) / perYear);
        if (Number(semMatch[2]) !== semYear || (yearOptions.includes(studyYear) && Number(studyYear[0]) !== semYear)) {
          cleanupAll();
          return res.status(400).json({ error: 'The selected semester does not match your current study year.' });
        }
      } else if (yearOptions.includes(studyYear)) {
        cleanupAll();
        return res.status(400).json({ error: 'Select your current semester.' });
      }

      const fullName = stripUnsafeText(payload.fullName || req.user.name, 120);
      const email = String(payload.email || req.user.email || '').trim().toLowerCase();
      if (!fullName || !isValidEmail(email) || email !== req.user.email) {
        cleanupAll();
        return res.status(400).json({ error: 'Use the verified email address on your account.' });
      }

      const checkUrl = (val) => {
        const s = stripUnsafeText(val, 500);
        return s && isValidHttpUrl(s) ? s : '';
      };

      // Load active immutable form version and validate answers
      const activeVersion = roleSpec.activeFormVersion || 1;
      const formVersionDoc = await getCollection('formVersions').findOne(
        { roleId: roleSpec.id, version: activeVersion },
        { projection: { _id: 0 } }
      );

      let answers = {};
      let answersById = {};
      const formSnapshot = formVersionDoc ? formVersionDoc.fields : [];

      if (payload.answersById && formVersionDoc) {
        const extraUploadedIds = new Set(uploadedFiles
          .filter((file) => file.fieldname !== 'cv' && file.fieldname !== 'applicantPhoto')
          .map((file) => file.fieldname));
        const dynCheck = validateDynamicAnswers(formVersionDoc.fields, payload.answersById, extraUploadedIds);
        if (!dynCheck.ok) {
          cleanupAll();
          return res.status(400).json({ error: Object.values(dynCheck.errors)[0], fieldErrors: dynCheck.errors });
        }
        answersById = dynCheck.answersById;
        answers = dynCheck.displayAnswers;
      } else if (payload.answers && typeof payload.answers === 'object' && !Array.isArray(payload.answers)) {
        // Legacy v1 compatibility
        for (const [k, v] of Object.entries(payload.answers).slice(0, 60)) {
          answers[stripUnsafeText(k, 300)] = stripUnsafeText(v, 5000);
        }
      }

      // Include availability Qs sent alongside dynamic form
      if (payload.availabilityAnswers && typeof payload.availabilityAnswers === 'object') {
        for (const [k, v] of Object.entries(payload.availabilityAnswers).slice(0, 30)) {
          answers[stripUnsafeText(k, 300)] = stripUnsafeText(v, 5000);
        }
      }

      const extraAttachments = uploadedFiles
        .filter((f) => f.fieldname !== 'cv' && f.fieldname !== 'applicantPhoto')
        .map((f) => ({
          fieldId: f.fieldname,
          originalName: f.originalname,
          size: f.size,
          storedFileName: f.filename,
        }));

      const nowIso = new Date().toISOString();
      const refId = generateRefId();
      const academicSystemLabel = academicSystem === 'tri'
        ? 'Tri-Semester (1–12 Semesters / 1–4 Years)'
        : 'Dual / Bi-Semester (1–8 Semesters / 1–4 Years)';

      const record = {
        _id: refId,
        refId,
        userId: req.user.id,
        submittedAt: nowIso,
        positionId: roleSpec.id,
        positionTitle: roleSpec.title,
        sectionCode: roleSpec.sectionCode,
        formVersionId: formVersionDoc ? formVersionDoc.id : `${roleSpec.id}_v1`,
        formVersion: formVersionDoc ? formVersionDoc.version : 1,
        formSnapshot,
        fullName,
        firstName: extractFirstName(fullName),
        email,
        phone: stripUnsafeText(payload.phone, 25),
        location: stripUnsafeText(payload.location, 150),
        university: stripUnsafeText(payload.university, 200),
        department: stripUnsafeText(payload.department, 150),
        academicSystem,
        academicSystemLabel,
        studyYear,
        semester,
        linkedinUrl: checkUrl(payload.linkedinUrl),
        githubUrl: checkUrl(payload.githubUrl),
        portfolioUrl: checkUrl(payload.portfolioUrl),
        referralSource: stripUnsafeText(payload.referralSource, 100),
        comments: stripUnsafeText(payload.comments, 3000),
        answers,
        answersById,
        declarationsAccepted: true,
        cvFileName: sanitizeDownloadFilename(cvFile.originalname, `${refId}_CV.pdf`),
        cvFileSize: cvFile.size,
        cvStoredFileSize: cvStorage.storedSize,
        cvWasCompressed: cvStorage.compressed,
        storedFileName: cvFile.filename,
        photoFileName: applicantPhoto.filename,
        photoMimeType: applicantPhotoInfo.mimeType,
        photoFileSize: applicantPhoto.size,
        extraAttachments,
        // Workflow fields
        status: 'New',
        statusHistory: [
          {
            from: null,
            to: 'New',
            byUserId: req.user.id,
            byName: fullName,
            byRole: req.user.role,
            reason: 'Application submitted',
            at: nowIso,
          },
        ],
        score: null,
        reviewerNotes: '',
        internalNotes: [],
        interviews: [],
        reviewedBy: '',
        reviewedAt: null,
      };

      try {
        await runWithOptionalTransaction(async (session) => {
          const opts = session ? { session } : {};
          await appsCol.insertOne(record, opts);
        });
      } catch (insertErr) {
        cleanupAll();
        if (insertErr.code === 11000) {
          return res.status(409).json({ error: `You have already submitted an application for ${roleSpec.title}.` });
        }
        throw insertErr;
      }

      await invalidateCacheByPattern(`${CACHE_PREFIX}hr-aggregate:*`);
      await logAudit({
        action: 'application.submitted',
        actor: req.user,
        targetType: 'application',
        targetId: refId,
        metadata: { positionId: roleSpec.id, formVersion: record.formVersion },
        req,
      });

      const emailPayload = buildApplicationReceivedEmail({
        firstName: record.firstName,
        application: record,
        roleSpec,
        settings,
      });
      const mailResult = await sendMail({
        to: record.email,
        recipientName: record.fullName,
        category: 'application_received',
        ...emailPayload,
      });

      const { _id, storedFileName, photoFileName, photoMimeType, photoFileSize, cvStoredFileSize, cvWasCompressed, extraAttachments: _ea, internalNotes: _in, ...safeRecord } = record;
      safeRecord.hasApplicantPhoto = Boolean(photoFileName);
      res.status(201).json({
        application: safeRecord,
        confirmationMessage: settings.confirmationMessage,
        mailStatus: mailResult.status,
        emailSent: mailResult.status === 'sent_smtp' || mailResult.status === 'queued',
      });
    }).catch((e) => {
      cleanupAll();
      next(e);
    });
  });
});

router.get('/mine', requireVerified, async (req, res) => {
  const mine = await getCollection('applications')
    .find(
      { userId: req.user.id },
      { projection: { storedFileName: 0, internalNotes: 0, extraAttachments: 0, _id: 0 } }
    )
    .sort({ submittedAt: -1 })
    .toArray();
  res.json({
    applications: mine.map(({ photoFileName, ...record }) => ({
      ...record,
      hasApplicantPhoto: Boolean(photoFileName),
    })),
  });
});

router.get('/:refId/photo', requireAuth, async (req, res, next) => {
  const record = await getCollection('applications').findOne({ refId: req.params.refId });
  if (!record) return res.status(404).json({ error: 'Application not found.' });
  if (!canUserAccessApplication(req, record)) return res.status(403).json({ error: 'Access denied for this document.' });
  const filePath = resolveSafePath(record.photoFileName);
  if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ error: 'Applicant photo not found.' });

  await logAudit({
    action: 'application.photo_viewed',
    targetType: 'application',
    targetId: record.refId,
    metadata: { positionId: record.positionId },
    req,
  });
  res.set({
    'Content-Type': record.photoMimeType || (path.extname(filePath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg'),
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
  res.sendFile(filePath, (error) => {
    if (!error) return;
    if ((error.code === 'ENOENT' || error.status === 404) && !res.headersSent) return res.status(404).end();
    next(error);
  });
});

/**
 * Generates a short-lived signed download URL (default 120s) for authorized users.
 */
router.get('/:refId/cv-link', requireAuth, async (req, res) => {
  const rec = await getCollection('applications').findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });
  if (!canUserAccessApplication(req, rec)) {
    return res.status(403).json({ error: 'Access denied for this document.' });
  }
  const { exp, sig } = createSignedDownloadToken({
    refId: rec.refId,
    userId: req.user.id,
    fileKey: 'cv',
    ttlSec: SIGNED_URL_TTL_SEC,
  });
  res.json({
    url: `/api/applications/${encodeURIComponent(rec.refId)}/cv?uid=${encodeURIComponent(req.user.id)}&exp=${exp}&sig=${sig}`,
    expiresInSec: SIGNED_URL_TTL_SEC,
  });
});

/**
 * Protected PDF CV download endpoint.
 * Enforces applicant ownership OR HR assignment scope OR Admin role.
 * Also supports short-lived HMAC signed URLs tied to refId + userId + exp.
 */
router.get('/:refId/cv', async (req, res) => {
  const rec = await getCollection('applications').findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });

  let authorized = false;
  if (req.query.sig && req.query.exp && req.query.uid) {
    const validSig = verifySignedDownloadToken({
      refId: rec.refId,
      userId: String(req.query.uid),
      fileKey: 'cv',
      exp: req.query.exp,
      sig: req.query.sig,
    });
    if (validSig) {
      const tokenUser = await getCollection('users').findOne({ id: String(req.query.uid) });
      if (tokenUser && !tokenUser.suspended) {
        if (tokenUser.role === 'admin') authorized = true;
        else if (tokenUser.role === 'hr') {
          const assigned = await getCollection('hrAssignments').findOne({ userId: tokenUser.id, roleId: rec.positionId });
          authorized = Boolean(assigned);
        } else if (tokenUser.verified && rec.userId === tokenUser.id) {
          authorized = true;
        }
      }
    }
  } else {
    authorized = canUserAccessApplication(req, rec);
  }

  if (!authorized) {
    return res.status(req.user ? 403 : 401).json({ error: 'Forbidden.' });
  }

  const filePath = resolveSafePath(rec.storedFileName);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'CV file not found on server.' });
  }

  await logAudit({
    action: 'application.cv_downloaded',
    targetType: 'application',
    targetId: rec.refId,
    metadata: { positionId: rec.positionId },
    req,
  });

  const safeName = sanitizeDownloadFilename(rec.cvFileName, `${rec.refId}_CV.pdf`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  const streams = [fs.createReadStream(filePath)];
  if (String(rec.storedFileName).endsWith('.pdf.gz')) streams.push(zlib.createGunzip());
  streams.push(res);
  pipeline(...streams, (error) => {
    if (!error) return;
    if (res.headersSent) return res.destroy(error);
    next(error);
  });
});

module.exports = router;
