'use strict';

require('dotenv').config();
require('express-async-errors');

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const {
  initializeDatabase,
  closeDatabase,
  pingDatabase,
  getCollection,
  getSettings,
  getSmtp,
  setSettings,
  setSmtp,
  UPLOAD_DIR,
} = require('./lib/db');
const {
  OTP_TTL_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_MAX_ATTEMPTS,
  hashToken,
  hashPassword,
  verifyPassword,
  generateSixDigitOtp,
  createSession,
  clearSession,
  sanitizeUser,
  attachUser,
  requireAuth,
  requireVerified,
  requireHrOrAdmin,
  requireAdmin,
} = require('./lib/auth');
const {
  isSmtpConfigured,
  buildOtpEmail,
  buildApplicationReceivedEmail,
  sendMail,
} = require('./lib/mailer');

const app = express();
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pingDatabase();
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    console.error(`[HEALTH] Database check failed: ${err.message || err}`);
    res.status(503).json({ status: 'unavailable', database: 'disconnected' });
  }
});

app.use(attachUser);

app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many account requests. Please wait a few minutes and try again.' },
}));

// Multer storage for PDF CV uploads (randomized filename prevents path traversal)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, _file, cb) => {
    cb(null, `cv_${Date.now()}_${crypto.randomBytes(8).toString('hex')}.pdf`);
  },
});

const uploadCv = multer({
  storage,
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const extOk = /\.pdf$/i.test(file.originalname || '');
    const mimeOk = !file.mimetype || file.mimetype === 'application/pdf';
    if (!extOk || !mimeOk) {
      return cb(new Error('Only PDF files (.pdf) are accepted.'));
    }
    cb(null, true);
  },
});

function verifyPdfMagicBytes(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(5);
    const bytesRead = fs.readSync(fd, buf, 0, 5, 0);
    fs.closeSync(fd);
    return bytesRead >= 4 && buf.slice(0, 4).toString('ascii') === '%PDF';
  } catch {
    return false;
  }
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function isValidEmail(val) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(val || '').trim());
}

function generateRefId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[crypto.randomInt(0, chars.length)];
  return `MSD-2026-${suffix}`;
}

function extractFirstName(fullName) {
  const cleaned = String(fullName || '').trim().replace(/\s+/g, ' ');
  return cleaned.split(' ')[0] || 'Applicant';
}

async function issueOtpForUser(user) {
  const code = generateSixDigitOtp();
  const now = Date.now();
  const otp = {
    email: user.email,
    codeHash: hashToken(code),
    expiresAt: now + OTP_TTL_MS,
    expiresOn: new Date(now + OTP_TTL_MS),
    attempts: 0,
    createdAt: new Date(now).toISOString(),
    lastSentAt: now,
  };
  await getCollection('otps').replaceOne({ email: user.email }, { ...otp, _id: user.email }, { upsert: true });
  return code;
}

// ---------------------------------------------------------------------------
// Public Config Endpoint
// ---------------------------------------------------------------------------
app.get('/api/config', (req, res) => {
  Promise.all([
    getSettings(),
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    getSmtp(),
  ]).then(([settings, roles, smtp]) => {
    res.json({ settings, roles, emailConfigured: isSmtpConfigured(smtp), user: sanitizeUser(req.user) });
  }).catch((err) => res.status(500).json({ error: err.message }));
});

// ---------------------------------------------------------------------------
// Auth & 6-Digit Email Verification Endpoints
// ---------------------------------------------------------------------------
app.post('/api/auth/register', async (req, res) => {
  const fullName = String(req.body.name || '').trim().replace(/\s+/g, ' ');
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const smtp = await getSmtp();
  const settings = await getSettings();
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured. Ask the administrator to configure SMTP first.' });
  }
  const users = getCollection('users');
  const existing = await users.findOne({ email });
  if (existing) {
    return res.status(409).json({
      error: existing.verified
        ? 'An account with this email already exists. Please sign in.'
        : 'This email is already registered but not verified yet. Please sign in to verify your email.',
    });
  }

  const user = {
    id: crypto.randomUUID(),
    name: fullName,
    firstName: extractFirstName(fullName),
    email,
    passwordHash: hashPassword(password),
    role: 'user',
    verified: false,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };

  await users.insertOne({ ...user, _id: user.id });

  const code = await issueOtpForUser(user);
  const emailPayload = buildOtpEmail({ fullName: user.name, code, settings });
  const mailResult = await sendMail({
    to: user.email,
    recipientName: user.name,
    category: 'otp_verification',
    ...emailPayload,
  });
  if (mailResult.status !== 'sent_smtp') {
    await users.deleteOne({ id: user.id });
    await getCollection('otps').deleteOne({ email: user.email });
    return res.status(502).json({ error: `Could not send the verification email: ${mailResult.error || 'SMTP delivery failed.'}` });
  }

  await createSession(res, user.id);

  res.status(201).json({
    user: sanitizeUser(user),
    needsVerification: true,
    message: `A 6-digit verification code has been sent to ${user.email}.`,
  });
});

app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Please enter both email and password.' });
  }

  const users = getCollection('users');
  const user = await users.findOne({ email });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  user.lastLoginAt = new Date().toISOString();
  await users.updateOne({ id: user.id }, { $set: { lastLoginAt: user.lastLoginAt } });
  await createSession(res, user.id);

  res.json({
    user: sanitizeUser(user),
    needsVerification: !user.verified,
  });
});

app.post('/api/auth/verify-otp', requireAuth, async (req, res) => {
  if (req.user.verified) {
    return res.json({ user: sanitizeUser(req.user), message: 'Email is already verified.' });
  }

  const code = String(req.body.code || '').replace(/\D/g, '');
  if (code.length !== 6) {
    return res.status(400).json({ error: 'Please enter the exact 6-digit verification code.' });
  }

  const otps = getCollection('otps');
  const otpRecord = await otps.findOne({ email: req.user.email });
  if (!otpRecord) {
    return res.status(400).json({ error: 'No active verification code found. Please click Resend Code.' });
  }
  if (Date.now() > otpRecord.expiresAt) {
    await otps.deleteOne({ email: req.user.email });
    return res.status(400).json({ error: 'This verification code has expired. Please request a new code.' });
  }
  if (otpRecord.attempts >= OTP_MAX_ATTEMPTS) {
    await otps.deleteOne({ email: req.user.email });
    return res.status(429).json({ error: 'Too many incorrect attempts. Please request a new verification code.' });
  }

  const incomingHash = hashToken(code);
  const match =
    incomingHash.length === otpRecord.codeHash.length &&
    crypto.timingSafeEqual(Buffer.from(incomingHash, 'hex'), Buffer.from(otpRecord.codeHash, 'hex'));

  if (!match) {
    otpRecord.attempts += 1;
    await otps.updateOne({ email: req.user.email }, { $set: { attempts: otpRecord.attempts } });
    const left = Math.max(0, OTP_MAX_ATTEMPTS - otpRecord.attempts);
    return res.status(400).json({ error: `Incorrect verification code. ${left} attempt(s) remaining.` });
  }

  req.user.verified = true;
  await getCollection('users').updateOne({ id: req.user.id }, { $set: { verified: true } });
  await otps.deleteOne({ email: req.user.email });

  res.json({
    user: sanitizeUser(req.user),
    message: `Welcome, ${req.user.firstName}! Your email has been verified successfully.`,
  });
});

app.post('/api/auth/resend-otp', requireAuth, async (req, res) => {
  if (req.user.verified) {
    return res.json({ message: 'Your email is already verified.' });
  }

  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured. Ask the administrator to configure SMTP first.' });
  }
  const otps = getCollection('otps');
  const existing = await otps.findOne({ email: req.user.email });
  if (existing && Date.now() - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existing.lastSentAt)) / 1000);
    return res.status(429).json({ error: `Please wait ${waitSec}s before requesting another code.` });
  }

  const code = await issueOtpForUser(req.user);
  const emailPayload = buildOtpEmail({ fullName: req.user.name, code, settings });
  const mailResult = await sendMail({
    to: req.user.email,
    recipientName: req.user.name,
    category: 'otp_verification',
    ...emailPayload,
  });
  if (mailResult.status !== 'sent_smtp') {
    await otps.deleteOne({ email: req.user.email });
    return res.status(502).json({ error: `Could not send the verification email: ${mailResult.error || 'SMTP delivery failed.'}` });
  }

  res.json({
    message: `A new 6-digit verification code has been sent to ${req.user.email}.`,
  });
});

app.post('/api/auth/logout', async (req, res) => {
  await clearSession(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');

  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  if (!verifyPassword(currentPassword, req.user.passwordHash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  req.user.passwordHash = hashPassword(newPassword);
  req.user.mustChangePassword = false;
  await getCollection('users').updateOne({ id: req.user.id }, {
    $set: { passwordHash: req.user.passwordHash, mustChangePassword: false },
  });
  res.json({ ok: true, user: sanitizeUser(req.user), message: 'Password updated successfully.' });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  if (!req.user) return res.json({ user: null, applications: [] });
  const mine = await getCollection('applications')
    .find({ userId: req.user.id }, { projection: { storedFileName: 0, _id: 0 } })
    .sort({ submittedAt: -1 })
    .toArray();
  res.json({ user: sanitizeUser(req.user), applications: mine });
});

// ---------------------------------------------------------------------------
// Application Submission & Retrieval
// ---------------------------------------------------------------------------
app.post('/api/applications', requireVerified, async (req, res, next) => {
  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured. The administrator must configure SMTP before applications can be submitted.' });
  }

  uploadCv.single('cv')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'CV file exceeds the 10 MB maximum size.' });
      }
      return res.status(400).json({ error: err.message || 'File upload failed.' });
    }

    Promise.resolve().then(async () => {
    if (!settings.applicationsOpen) {
      safeUnlink(req.file?.path);
      return res.status(403).json({ error: 'Applications are currently closed by the administrator.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Please upload your CV/Resume in PDF format.' });
    }

    if (!verifyPdfMagicBytes(req.file.path)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
    }

    let payload;
    try {
      payload = JSON.parse(req.body.payload || '{}');
    } catch {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Invalid application payload.' });
    }

    const roleSpec = await getCollection('roles').findOne({ id: payload.positionId }, { projection: { _id: 0 } });
    if (!roleSpec) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Selected internship role was not found.' });
    }
    if (!roleSpec.open) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: `${roleSpec.title} is currently closed for applications.` });
    }
    if (!payload.declarationsAccepted) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'All 5 declaration statements must be confirmed.' });
    }

    const academicSystem = String(payload.academicSystem || '');
    if (!['dual', 'tri'].includes(academicSystem)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Select either the dual- or tri-semester academic system.' });
    }

    const studyYear = String(payload.studyYear || '').trim();
    const semester = String(payload.semester || '').trim();
    const yearOptions = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
    const otherStudyOptions = ['Fresh Graduate', 'Master’s Student', 'Self-Taught / Other'];
    if (![...yearOptions, ...otherStudyOptions].includes(studyYear)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Select a valid current study year or applicant category.' });
    }

    const semesterMatch = semester.match(/^Semester ([1-9]|1[0-2]) \(Year ([1-4])\)$/);
    const maxSemester = academicSystem === 'tri' ? 12 : 8;
    const semestersPerYear = academicSystem === 'tri' ? 3 : 2;
    if (semester && (!semesterMatch || Number(semesterMatch[1]) > maxSemester)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: `Select a valid semester from 1 to ${maxSemester}.` });
    }
    if (semesterMatch) {
      const semesterNumber = Number(semesterMatch[1]);
      const semesterYear = Math.ceil(semesterNumber / semestersPerYear);
      if (Number(semesterMatch[2]) !== semesterYear) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'The selected semester does not match its academic year.' });
      }
      if (yearOptions.includes(studyYear) && Number(studyYear[0]) !== semesterYear) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'The selected semester does not match your current study year.' });
      }
    } else if (yearOptions.includes(studyYear)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Select your current semester.' });
    }

    const academicSystemLabel =
      academicSystem === 'tri'
        ? 'Tri-Semester (1–12 Semesters / 1–4 Years)'
        : 'Dual / Bi-Semester (1–8 Semesters / 1–4 Years)';

    const fullName = String(payload.fullName || req.user.name || '').trim();
    const email = String(payload.email || req.user.email || '').trim().toLowerCase();
    if (!fullName || !isValidEmail(email)) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Valid full name and email address are required.' });
    }
    if (email !== String(req.user.email || '').toLowerCase()) {
      safeUnlink(req.file.path);
      return res.status(400).json({ error: 'Use the email address verified for your account.' });
    }

    const refId = generateRefId();
    const record = {
      refId,
      userId: req.user.id,
      submittedAt: new Date().toISOString(),
      positionId: roleSpec.id,
      positionTitle: roleSpec.title,
      sectionCode: roleSpec.sectionCode,
      fullName,
      firstName: extractFirstName(fullName),
      email,
      phone: String(payload.phone || '').trim(),
      location: String(payload.location || '').trim(),
      university: String(payload.university || '').trim(),
      department: String(payload.department || '').trim(),
      academicSystem,
      academicSystemLabel,
      studyYear,
      semester,
      linkedinUrl: String(payload.linkedinUrl || '').trim(),
      githubUrl: String(payload.githubUrl || '').trim(),
      portfolioUrl: String(payload.portfolioUrl || '').trim(),
      referralSource: String(payload.referralSource || '').trim(),
      comments: String(payload.comments || '').trim(),
      answers: payload.answers && typeof payload.answers === 'object' ? payload.answers : {},
      declarationsAccepted: true,
      cvFileName: req.file.originalname,
      cvFileSize: req.file.size,
      storedFileName: req.file.filename,
      // HR Review Fields
      status: 'New',
      score: null,
      reviewerNotes: '',
      reviewedBy: '',
      reviewedAt: null,
    };

    await getCollection('applications').insertOne({ ...record, _id: record.refId });

    // Send Application Received HTML email with full role requirements
    const emailPayload = buildApplicationReceivedEmail({
      fullName: record.fullName,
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

    const { storedFileName, ...safeRecord } = record;
    res.status(201).json({
      application: safeRecord,
      confirmationMessage: settings.confirmationMessage,
      mailStatus: mailResult.status,
      emailSent: mailResult.status === 'sent_smtp',
    });
    }).catch((error) => {
      safeUnlink(req.file?.path);
      next(error);
    });
  });
});

app.get('/api/applications/mine', requireAuth, async (req, res) => {
  const mine = await getCollection('applications')
    .find({ userId: req.user.id }, { projection: { storedFileName: 0, _id: 0 } })
    .sort({ submittedAt: -1 })
    .toArray();
  res.json({ applications: mine });
});

app.get('/api/applications/:refId/cv', requireAuth, async (req, res) => {
  const rec = await getCollection('applications').findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });

  const isPrivileged = req.user.role === 'admin' || req.user.role === 'hr';
  if (!isPrivileged && rec.userId !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden.' });
  }

  const filePath = path.join(UPLOAD_DIR, path.basename(rec.storedFileName || ''));
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'CV file not found on server.' });
  }

  const safeDownloadName = String(rec.cvFileName || `${rec.refId}_CV.pdf`).replace(/[^\w.\- ]+/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${safeDownloadName}"`);
  fs.createReadStream(filePath).pipe(res);
});

// ---------------------------------------------------------------------------
// HR Dashboard APIs (Admin + Authorized HR Only)
// ---------------------------------------------------------------------------
app.get('/api/hr/applications', requireHrOrAdmin, async (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const roleFilter = String(req.query.role || '').trim();
  const statusFilter = String(req.query.status || '').trim();
  const applicationsCollection = getCollection('applications');
  const filter = {};
  if (roleFilter) filter.positionId = roleFilter;
  if (statusFilter) filter.status = statusFilter;
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = ['refId', 'fullName', 'email', 'university', 'department', 'positionTitle']
      .map((field) => ({ [field]: { $regex: escapedSearch, $options: 'i' } }));
  }

  const [roles, total, roleCounts, statusCounts, matchingApplications] = await Promise.all([
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    applicationsCollection.countDocuments(),
    applicationsCollection.aggregate([{ $group: { _id: '$positionId', count: { $sum: 1 } } }]).toArray(),
    applicationsCollection.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray(),
    applicationsCollection.find(filter, { projection: { storedFileName: 0, _id: 0 } }).sort({ submittedAt: -1 }).toArray(),
  ]);
  const counts = {
    total,
    byRole: {},
    byStatus: { New: 0, Shortlisted: 0, Interview: 0, Selected: 0, Rejected: 0 },
  };
  roles.forEach((role) => (counts.byRole[role.id] = 0));
  roleCounts.forEach(({ _id, count }) => (counts.byRole[_id] = count));
  statusCounts.forEach(({ _id, count }) => { if (_id) counts.byStatus[_id] = count; });

  res.json({ counts, applications: matchingApplications });
});

app.patch('/api/hr/applications/:refId', requireHrOrAdmin, async (req, res) => {
  const applications = getCollection('applications');
  const rec = await applications.findOne({ refId: req.params.refId });
  if (!rec) return res.status(404).json({ error: 'Application not found.' });

  const allowedStatuses = ['New', 'Shortlisted', 'Interview', 'Selected', 'Rejected'];
  const changes = {};
  if (req.body.status !== undefined) {
    if (!allowedStatuses.includes(req.body.status)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    changes.status = req.body.status;
  }
  if (req.body.score !== undefined) {
    const val = req.body.score === '' || req.body.score === null ? null : Number(req.body.score);
    if (val !== null && (Number.isNaN(val) || val < 0 || val > 10)) {
      return res.status(400).json({ error: 'Score must be between 0 and 10.' });
    }
    changes.score = val;
  }
  if (req.body.reviewerNotes !== undefined) {
    changes.reviewerNotes = String(req.body.reviewerNotes || '').slice(0, 2000);
  }
  changes.reviewedBy = req.user.name;
  changes.reviewedAt = new Date().toISOString();
  await applications.updateOne({ refId: req.params.refId }, { $set: changes });

  const updated = await applications.findOne({ refId: req.params.refId });
  const { storedFileName, _id, ...safe } = updated;
  res.json({ application: safe });
});

app.delete('/api/hr/applications/:refId', requireAdmin, async (req, res) => {
  const applications = getCollection('applications');
  const removed = await applications.findOneAndDelete({ refId: req.params.refId });
  if (!removed) return res.status(404).json({ error: 'Application not found.' });

  if (removed.storedFileName) {
    safeUnlink(path.join(UPLOAD_DIR, path.basename(removed.storedFileName)));
  }
  res.json({ ok: true });
});

app.get('/api/hr/export.csv', requireHrOrAdmin, async (_req, res) => {
  const applications = await getCollection('applications').find().sort({ submittedAt: -1 }).toArray();
  const answerKeys = new Set();
  applications.forEach((application) => Object.keys(application.answers || {}).forEach((key) => answerKeys.add(key)));

  const headers = [
    'Reference ID', 'Submitted At', 'Status', 'Score (0-10)', 'Reviewer Notes',
    'Position', 'Full Name', 'Email', 'Phone', 'Location', 'University', 'Department',
    'Academic System', 'Study Year', 'Semester', 'LinkedIn', 'GitHub', 'Portfolio',
    'Referral Source', 'CV Filename', 'Additional Comments',
    ...Array.from(answerKeys),
  ];

  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [
    headers.map(csvCell).join(','),
    ...applications.map((a) =>
      headers
        .map((h) => {
          const map = {
            'Reference ID': a.refId,
            'Submitted At': a.submittedAt,
            Status: a.status,
            'Score (0-10)': a.score ?? '',
            'Reviewer Notes': a.reviewerNotes,
            Position: a.positionTitle,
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
          return csvCell(h in map ? map[h] : a.answers?.[h] ?? '');
        })
        .join(',')
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="M-Square-Devs-Internship-Applications-2026.csv"');
  res.send(rows.join('\n'));
});

// ---------------------------------------------------------------------------
// Admin Panel APIs (Admin Only)
// ---------------------------------------------------------------------------
app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
  const applications = getCollection('applications');
  const users = getCollection('users');
  const outbox = getCollection('outbox');
  const [roles, totalUsers, verifiedUsers, hrStaffCount, adminCount, totalApplications, pendingReviews, shortlisted, emailsSent, roleCounts, smtp, settings] = await Promise.all([
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    users.countDocuments(),
    users.countDocuments({ verified: true }),
    users.countDocuments({ role: 'hr' }),
    users.countDocuments({ role: 'admin' }),
    applications.countDocuments(),
    applications.countDocuments({ status: 'New' }),
    applications.countDocuments({ status: { $in: ['Shortlisted', 'Interview', 'Selected'] } }),
    outbox.countDocuments({ status: 'sent_smtp' }),
    applications.aggregate([{ $group: { _id: '$positionId', count: { $sum: 1 } } }]).toArray(),
    getSmtp(),
    getSettings(),
  ]);
  const byRole = {};
  roles.forEach((role) => (byRole[role.id] = 0));
  roleCounts.forEach(({ _id, count }) => (byRole[_id] = count));

  res.json({
    totalUsers, verifiedUsers, hrStaffCount, adminCount, totalApplications, pendingReviews, shortlisted,
    emailsSent,
    emailConfigured: isSmtpConfigured(smtp),
    applicationsOpen: Boolean(settings.applicationsOpen),
    byRole,
  });
});

app.get('/api/admin/users', requireAdmin, async (_req, res) => {
  const users = await getCollection('users').find({}, { projection: { _id: 0 } }).toArray();
  res.json({ users: users.map(sanitizeUser) });
});

app.patch('/api/admin/users/:id', requireAdmin, async (req, res) => {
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
    changes.role = req.body.role;
  }
  if (req.body.verified !== undefined) {
    changes.verified = Boolean(req.body.verified);
  }
  if (Object.keys(changes).length) await users.updateOne({ id: req.params.id }, { $set: changes });
  res.json({ user: sanitizeUser({ ...target, ...changes }) });
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own active Admin account.' });
  }
  const removed = await getCollection('users').findOneAndDelete({ id: req.params.id });
  if (!removed) return res.status(404).json({ error: 'User not found.' });
  await getCollection('sessions').deleteMany({ userId: removed.id });
  res.json({ ok: true });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const settings = await getSettings();
  const allowed = [
    'companyName', 'tagline', 'recruitmentTitle', 'officialEmail', 'supportEmail',
    'location', 'recruitmentType', 'internshipType', 'internshipDuration',
    'weeklyCommitment', 'targetApplicants', 'applicationsOpen', 'announcementBanner',
    'unpaidNotice', 'aboutSummary', 'chairmanMessage', 'managingDirectorMessage',
    'aboutMission', 'aboutVision', 'confirmationMessage',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      settings[key] = key === 'applicationsOpen' ? Boolean(req.body[key]) : String(req.body[key]).trim();
    }
  }
  await setSettings(settings);
  res.json({ settings, message: 'Site settings saved and applied live.' });
});

app.put('/api/admin/roles/:id', requireAdmin, async (req, res) => {
  const roles = getCollection('roles');
  const role = await roles.findOne({ id: req.params.id }, { projection: { _id: 0 } });
  if (!role) return res.status(404).json({ error: 'Role not found.' });

  const strFields = ['title', 'shortDesc', 'overview'];
  for (const f of strFields) {
    if (req.body[f] !== undefined) role[f] = String(req.body[f]).trim();
  }
  if (req.body.open !== undefined) role.open = Boolean(req.body.open);

  const listFields = ['requirements', 'preferredSkills', 'responsibilities', 'tools', 'outcomes'];
  for (const f of listFields) {
    if (Array.isArray(req.body[f])) {
      role[f] = req.body[f].map((x) => String(x).trim()).filter(Boolean);
    }
  }
  await roles.updateOne({ id: req.params.id }, { $set: role });
  res.json({ role, message: `${role.title} specification updated live.` });
});

app.get('/api/admin/smtp', requireAdmin, async (_req, res) => {
  const [s, settings] = await Promise.all([getSmtp(), getSettings()]);
  res.json({
    enabled: Boolean(s.enabled),
    host: s.host || '',
    port: Number(s.port || 465),
    secure: Boolean(s.secure),
    user: s.user || '',
    hasPassword: Boolean(s.pass),
    fromName: s.fromName || '',
    fromEmail: s.fromEmail || settings.supportEmail,
    emailConfigured: isSmtpConfigured(s),
  });
});

app.put('/api/admin/smtp', requireAdmin, async (req, res) => {
  const [existing, settings] = await Promise.all([getSmtp(), getSettings()]);
  const smtp = {
    enabled: Boolean(req.body.enabled),
    host: String(req.body.host || '').trim(),
    port: Number(req.body.port || 465),
    secure: Boolean(req.body.secure),
    user: String(req.body.user || '').trim(),
    pass: req.body.pass ? String(req.body.pass) : existing.pass || '',
    fromName: String(req.body.fromName || 'M-Square Devs Recruitment').trim(),
    fromEmail: String(req.body.fromEmail || settings.supportEmail).trim(),
  };
  await setSmtp(smtp);
  res.json({
    ok: true,
    emailConfigured: isSmtpConfigured(smtp),
    message: isSmtpConfigured(smtp)
      ? 'SMTP saved and active! Real emails will now be delivered.'
      : 'SMTP settings saved but incomplete. Live email delivery remains disabled until host, username, and App Password are provided.',
  });
});

app.post('/api/admin/smtp/test', requireAdmin, async (req, res) => {
  const to = String(req.body.to || req.user.email).trim();
  if (!isValidEmail(to)) return res.status(400).json({ error: 'Enter a valid test recipient email.' });

  const mailResult = await sendMail({
    to,
    recipientName: req.user.name,
    category: 'test',
    subject: 'M-Square Devs SMTP Test Email',
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;padding:24px;background:#f4f7fc;">
      <div style="max-width:520px;margin:auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #cbd5e1;">
        <div style="background:#0b1f3a;color:#22d3ee;padding:18px 24px;font-weight:700;">M-Square Devs — SMTP Connection Test</div>
        <div style="padding:20px 24px;color:#334155;">
          <p>Hi <strong>${req.user.firstName}</strong>,</p>
          <p>Your M-Square Devs Internship Portal email system is working properly!</p>
          <p style="font-size:12px;color:#64748b;">Sent directly through the configured SMTP account.</p>
        </div>
      </div>
    </div>`,
    text: `Hi ${req.user.firstName}, your M-Square Devs SMTP test succeeded.`,
  });

  if (mailResult.status !== 'sent_smtp') {
    return res.status(mailResult.status === 'not_configured' ? 503 : 502).json(mailResult);
  }
  res.json(mailResult);
});

app.get('/api/admin/outbox', requireAdmin, async (_req, res) => {
  const list = await getCollection('outbox')
    .find({ status: { $in: ['sent_smtp', 'failed_smtp'] } }, { projection: { html: 0, _id: 0 } })
    .sort({ sentAt: -1 })
    .toArray();
  res.json({ emails: list });
});

app.get('/api/admin/outbox/:id', requireAdmin, async (req, res) => {
  const email = await getCollection('outbox').findOne({ id: req.params.id }, { projection: { _id: 0 } });
  if (!email || email.status === 'local_outbox') return res.status(404).json({ error: 'Email not found.' });
  res.json({ email });
});

// ---------------------------------------------------------------------------
// Static Frontend & SPA Fallback
// ---------------------------------------------------------------------------
const PUBLIC_DIR = path.join(__dirname, '..', 'frontend');
app.use(express.static(PUBLIC_DIR));

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(`[API] ${err.message || err}`);
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? 'The PDF must be 10 MB or smaller.'
      : 'The uploaded file could not be accepted.';
    return res.status(400).json({ error: message });
  }
  if (err.message === 'Only PDF files (.pdf) are accepted.') {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: 'An internal server error occurred.' });
});

async function startServer() {
  await initializeDatabase();
  const smtp = await getSmtp();
  const server = app.listen(PORT, HOST, () => {
    console.log(`M-Square Devs Portal running at http://${HOST}:${PORT}`);
    console.log(`MongoDB connected; email delivery: ${isSmtpConfigured(smtp) ? 'LIVE SMTP' : 'SMTP SETUP REQUIRED'}`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[SHUTDOWN] Draining HTTP connections.');
    const forceCloseTimer = setTimeout(() => {
      console.error('[SHUTDOWN] Graceful shutdown timed out; closing remaining HTTP connections.');
      server.closeAllConnections();
    }, 15_000);
    forceCloseTimer.unref();
    server.close(async (err) => {
      clearTimeout(forceCloseTimer);
      if (err) {
        console.error(`[SHUTDOWN] HTTP server close failed: ${err.message}`);
        process.exitCode = 1;
      }
      try {
        await closeDatabase();
      } catch (closeError) {
        console.error(`[SHUTDOWN] MongoDB close failed: ${closeError.message}`);
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch(async (err) => {
  const message = String(err.message || err);
  const serverErrors = err.reason?.servers
    ? Array.from(err.reason.servers.values()).map((server) => server.error?.message || '').join('\n')
    : '';
  if (/MongoServerSelectionError/i.test(err.name || '') && /TLS|SSL|alert number 80|handshake/i.test(`${message}\n${serverErrors}`)) {
    console.error('[STARTUP] MongoDB TLS handshake failed. Keep TLS verification enabled; check the Atlas cluster state and network access list, then confirm outbound TCP 27017 is allowed.');
  }
  console.error(`[STARTUP] ${message}`);
  await closeDatabase().catch(() => {});
  process.exitCode = 1;
});
