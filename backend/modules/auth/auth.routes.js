'use strict';

const crypto = require('crypto');
const express = require('express');
const { getCollection, getSettings, getSmtp } = require('../../lib/db');
const {
  OTP_RESEND_COOLDOWN_MS,
  LOGIN_MAX_FAILURES,
  LOGIN_LOCK_MS,
  hashToken,
  hashPassword,
  verifyPassword,
  createSession,
  rotateSession,
  clearSession,
  revokeAllUserSessions,
  issueOtp,
  verifyAndConsumeOtp,
  generateMfaSetup,
  verifyTotpCode,
  encryptMfaSecret,
  decryptMfaSecret,
  getAssignedRoleIds,
  sanitizeUser,
  requireAuth,
  mfaRequiredForPrivileged,
} = require('../../lib/auth');
const { isSmtpConfigured, buildOtpEmail, sendMailDirect } = require('../../lib/mailer');
const { createLimiter } = require('../../lib/rateLimiter');
const { normalizeEmail, isValidEmail, validateStrongPassword, stripUnsafeText } = require('../../lib/validators');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();
const PRIVILEGED_ROLES = new Set(['admin', 'hr']);

const authLimiter = createLimiter({
  prefix: 'auth',
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: 'Too many account requests. Please wait a few minutes and try again.',
});

const strictOtpLimiter = createLimiter({
  prefix: 'otp',
  windowMs: 10 * 60 * 1000,
  limit: 15,
  message: 'Too many verification attempts. Please wait and try again.',
});

router.use(authLimiter);

function extractFirstName(fullName) {
  return stripUnsafeText(fullName, 120).replace(/\s+/g, ' ').split(' ')[0] || 'Applicant';
}

async function verifyCurrentMfa(user, rawCode) {
  if (!user.mfaEnabled || !user.mfaSecretEncrypted) return false;
  const code = String(rawCode || '').trim();
  const secret = decryptMfaSecret(user.mfaSecretEncrypted, user.id);
  if (verifyTotpCode(secret, code)) return true;

  const normalizedBackup = code.replace(/-/g, '').toUpperCase();
  if (normalizedBackup.length < 8) return false;
  const backupHash = hashToken(normalizedBackup);
  const result = await getCollection('users').updateOne(
    { id: user.id, mfaBackupCodeHashes: backupHash },
    { $pull: { mfaBackupCodeHashes: backupHash } }
  );
  return result.modifiedCount === 1;
}

router.post('/register', async (req, res) => {
  const fullName = stripUnsafeText(req.body.name, 120).replace(/\s+/g, ' ');
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  const pwdError = validateStrongPassword(password);
  if (pwdError) return res.status(400).json({ error: pwdError });

  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured. Ask the administrator to configure SMTP first.' });
  }

  const users = getCollection('users');
  const existing = await users.findOne({ email });
  if (existing) {
    return res.status(409).json({
      error: existing.verified
        ? 'An account with this email already exists. Please sign in.'
        : 'This email already has an unverified account. Sign in with its password, then choose Resend Code if needed.',
    });
  }

  const user = {
    _id: crypto.randomUUID(),
    name: fullName,
    firstName: extractFirstName(fullName),
    email,
    passwordHash: await hashPassword(password),
    role: 'user',
    verified: false,
    suspended: false,
    suspendedReason: '',
    mfaEnabled: false,
    mfaSecretEncrypted: null,
    mfaBackupCodeHashes: [],
    failedLoginCount: 0,
    lockedUntil: null,
    mustChangePassword: false,
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };
  user.id = user._id;

  try {
    await users.insertOne(user);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    throw err;
  }

  const code = await issueOtp(user.email, 'email_verify');
  const emailPayload = buildOtpEmail({ firstName: user.firstName, code, settings, purpose: 'email_verify' });
  const mailResult = await sendMailDirect({
    to: user.email,
    recipientName: user.name,
    category: 'otp_verification',
    ...emailPayload,
  });

  if (mailResult.status !== 'sent_smtp') {
    await users.deleteOne({ id: user.id });
    await getCollection('otps').deleteOne({ _id: `${user.email}:email_verify` });
    return res.status(502).json({ error: 'Could not send the verification email. Please verify email settings or try again later.' });
  }

  await createSession(req, res, user.id, { mfaVerified: false });
  await logAudit({ action: 'auth.register', actor: user, targetType: 'user', targetId: user.id, req });

  res.status(201).json({
    user: sanitizeUser(user, []),
    needsVerification: true,
    message: `A 6-digit verification code has been sent to ${user.email}. It expires in 5 minutes.`,
  });
});

router.post('/login', async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');

  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Please enter both email and password.' });
  }

  const users = getCollection('users');
  const user = await users.findOne({ email });
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.suspended) {
    return res.status(403).json({ error: 'This account has been suspended. Contact support for assistance.' });
  }
  if (user.lockedUntil && Date.now() < user.lockedUntil) {
    const mins = Math.ceil((user.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ error: `Account temporarily locked due to repeated failed attempts. Try again in ${mins} minute(s).` });
  }

  const settings = await getSettings();
  const mfaPolicyEnabled = mfaRequiredForPrivileged(settings);
  const mfaSetupRequired = PRIVILEGED_ROLES.has(user.role) && mfaPolicyEnabled && !user.mfaEnabled;
  const mfaRequired = Boolean(user.mfaEnabled || mfaSetupRequired);

  const { valid, needsRehash } = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const nextFailures = (user.failedLoginCount || 0) + 1;
    const update = { failedLoginCount: nextFailures };
    if (nextFailures >= LOGIN_MAX_FAILURES) {
      update.lockedUntil = Date.now() + LOGIN_LOCK_MS;
      await logAudit({ action: 'auth.lockout', actor: user, targetType: 'user', targetId: user.id, req });
    }
    await users.updateOne({ id: user.id }, { $set: update });
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const setUpdate = {
    lastLoginAt: new Date().toISOString(),
    failedLoginCount: 0,
    lockedUntil: null,
  };
  if (needsRehash) {
    setUpdate.passwordHash = await hashPassword(password);
  }
  await users.updateOne({ id: user.id }, { $set: setUpdate });

  // Session rotation on login prevents session fixation
  await rotateSession(req, res, user.id, { mfaVerified: !mfaRequired });
  const assignedRoleIds = user.role === 'hr' ? await getAssignedRoleIds(user.id) : [];

  await logAudit({
    action: needsRehash ? 'auth.login_password_migrated_argon2id' : 'auth.login',
    actor: user,
    targetType: 'user',
    targetId: user.id,
    req,
  });

  res.json({
    user: sanitizeUser(user, assignedRoleIds),
    needsVerification: !user.verified,
    mfaRequired,
    mfaSetupRequired,
    mfaRequiredForPrivileged: mfaPolicyEnabled,
  });
});

router.post('/verify-otp', strictOtpLimiter, requireAuth, async (req, res) => {
  if (req.user.verified) {
    return res.json({ user: sanitizeUser(req.user, req.assignedRoleIds), message: 'Email is already verified.' });
  }

  const result = await verifyAndConsumeOtp(req.user.email, 'email_verify', req.body.code);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  req.user.verified = true;
  await getCollection('users').updateOne({ id: req.user.id }, { $set: { verified: true } });
  await logAudit({ action: 'auth.email_verified', actor: req.user, targetType: 'user', targetId: req.user.id, req });

  res.json({
    user: sanitizeUser(req.user, req.assignedRoleIds),
    message: `Welcome, ${req.user.firstName}! Your email has been verified successfully.`,
  });
});

router.post('/resend-otp', strictOtpLimiter, requireAuth, async (req, res) => {
  if (req.user.verified) {
    return res.json({ message: 'Your email is already verified.' });
  }

  const [smtp, settings] = await Promise.all([getSmtp(), getSettings()]);
  if (!isSmtpConfigured(smtp)) {
    return res.status(503).json({ error: 'Email delivery is not configured.' });
  }

  const otps = getCollection('otps');
  const existing = await otps.findOne({ _id: `${req.user.email}:email_verify` });
  if (existing && Date.now() - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existing.lastSentAt)) / 1000);
    return res.status(429).json({ error: `Please wait ${waitSec}s before requesting another code.` });
  }

  const code = await issueOtp(req.user.email, 'email_verify');
  const emailPayload = buildOtpEmail({ firstName: req.user.firstName, code, settings, purpose: 'email_verify' });
  const mailResult = await sendMailDirect({
    to: req.user.email,
    recipientName: req.user.name,
    category: 'otp_verification',
    ...emailPayload,
  });
  if (mailResult.status !== 'sent_smtp') {
    await otps.deleteOne({ _id: `${req.user.email}:email_verify` });
    return res.status(502).json({ error: 'Could not send the verification email. Please try again shortly.' });
  }

  res.json({ message: `A new 6-digit verification code has been sent to ${req.user.email}. It expires in 5 minutes.` });
});

router.post('/forgot-password', strictOtpLimiter, async (req, res) => {
  const email = normalizeEmail(req.body.email);
  // Always return generic success message to prevent account enumeration
  const genericMsg = 'If an account exists for that email, a 6-digit password reset code has been sent.';
  if (!isValidEmail(email)) return res.json({ message: genericMsg });

  const [smtp, settings, user] = await Promise.all([
    getSmtp(),
    getSettings(),
    getCollection('users').findOne({ email }),
  ]);

  if (!user || user.suspended || !isSmtpConfigured(smtp)) {
    return res.json({ message: genericMsg });
  }

  const existing = await getCollection('otps').findOne({ _id: `${email}:password_reset` });
  if (existing && Date.now() - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    return res.json({ message: genericMsg });
  }

  const code = await issueOtp(email, 'password_reset');
  const emailPayload = buildOtpEmail({ firstName: user.firstName, code, settings, purpose: 'password_reset' });
  const mailResult = await sendMailDirect({
    to: user.email,
    recipientName: user.name,
    category: 'password_reset',
    ...emailPayload,
  });
  if (mailResult.status !== 'sent_smtp') {
    await getCollection('otps').deleteOne({ _id: `${email}:password_reset` });
  }
  await logAudit({ action: 'auth.password_reset_requested', actor: user, targetType: 'user', targetId: user.id, req });

  res.json({ message: genericMsg });
});

router.post('/reset-password', strictOtpLimiter, async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const code = String(req.body.code || '');
  const newPassword = String(req.body.newPassword || '');

  if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  const pwdError = validateStrongPassword(newPassword);
  if (pwdError) return res.status(400).json({ error: pwdError });

  const result = await verifyAndConsumeOtp(email, 'password_reset', code);
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  const users = getCollection('users');
  const user = await users.findOne({ email });
  if (!user) return res.status(400).json({ error: 'Account not found.' });

  await users.updateOne(
    { id: user.id },
    {
      $set: {
        passwordHash: await hashPassword(newPassword),
        mustChangePassword: false,
        failedLoginCount: 0,
        lockedUntil: null,
        verified: true,
      },
    }
  );
  // Revoke all existing sessions on password reset
  await revokeAllUserSessions(user.id);
  await logAudit({ action: 'auth.password_reset_completed', actor: user, targetType: 'user', targetId: user.id, req });

  res.json({ ok: true, message: 'Password reset successful. Please sign in with your new password.' });
});

// ---------------------------------------------------------------------------
// MFA (TOTP) for HR & Super Admin
// ---------------------------------------------------------------------------
router.post('/mfa/setup', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'hr') {
    return res.status(403).json({ error: 'MFA setup is currently enabled for HR and Admin accounts.' });
  }
  if (req.user.mfaEnabled && !(await verifyCurrentMfa(req.user, req.body.currentCode))) {
    return res.status(401).json({ error: 'Enter a valid current authenticator or unused backup code before replacing MFA.' });
  }

  const setup = generateMfaSetup(req.user.email);
  const encrypted = encryptMfaSecret(setup.secretBase32, req.user.id);
  const backupHashes = setup.backupCodes.map((c) => hashToken(c.replace(/-/g, '').toUpperCase()));

  await getCollection('users').updateOne(
    { id: req.user.id },
    { $set: { mfaPendingSecretEncrypted: encrypted, mfaPendingBackupHashes: backupHashes } }
  );

  res.json({
    secretBase32: setup.secretBase32,
    otpauthUrl: setup.otpauthUrl,
    backupCodes: setup.backupCodes,
  });
});

router.post('/mfa/enable', strictOtpLimiter, requireAuth, async (req, res) => {
  const code = String(req.body.code || '');
  const pendingEnc = req.user.mfaPendingSecretEncrypted;
  if (!pendingEnc) {
    return res.status(400).json({ error: 'Start MFA setup first.' });
  }
  const secret = decryptMfaSecret(pendingEnc, req.user.id);
  if (!verifyTotpCode(secret, code)) {
    return res.status(400).json({ error: 'Invalid authenticator code. Please try again.' });
  }

  const updated = await getCollection('users').updateOne(
    { id: req.user.id, mfaPendingSecretEncrypted: pendingEnc },
    {
      $set: {
        mfaEnabled: true,
        mfaSecretEncrypted: pendingEnc,
        mfaBackupCodeHashes: req.user.mfaPendingBackupHashes || [],
      },
      $unset: { mfaPendingSecretEncrypted: '', mfaPendingBackupHashes: '' },
    }
  );
  if (updated.matchedCount !== 1) {
    return res.status(409).json({ error: 'MFA setup changed before verification. Please restart setup.' });
  }
  await rotateSession(req, res, req.user.id, { mfaVerified: true });
  await logAudit({ action: 'auth.mfa_enabled', actor: req.user, targetType: 'user', targetId: req.user.id, req });

  res.json({ ok: true, message: 'MFA has been enabled on your account.' });
});

router.post('/mfa/verify', strictOtpLimiter, requireAuth, async (req, res) => {
  if (!req.user.mfaEnabled || !req.user.mfaSecretEncrypted) {
    return res.json({ ok: true, user: sanitizeUser(req.user, req.assignedRoleIds) });
  }

  const rawCode = String(req.body.code || '').trim();
  const normalizedBackup = rawCode.replace(/-/g, '').toUpperCase();
  const secret = decryptMfaSecret(req.user.mfaSecretEncrypted, req.user.id);

  let ok = verifyTotpCode(secret, rawCode);
  let usedBackupHash = null;

  if (!ok && normalizedBackup.length >= 8) {
    const bHash = hashToken(normalizedBackup);
    if ((req.user.mfaBackupCodeHashes || []).includes(bHash)) {
      ok = true;
      usedBackupHash = bHash;
    }
  }

  if (!ok) {
    return res.status(400).json({ error: 'Invalid MFA or backup code.' });
  }

  if (usedBackupHash) {
    await getCollection('users').updateOne(
      { id: req.user.id },
      { $pull: { mfaBackupCodeHashes: usedBackupHash } }
    );
  }

  await rotateSession(req, res, req.user.id, { mfaVerified: true });
  await logAudit({
    action: usedBackupHash ? 'auth.mfa_verified_backup_code' : 'auth.mfa_verified',
    actor: req.user,
    targetType: 'user',
    targetId: req.user.id,
    req,
  });

  res.json({ ok: true, user: sanitizeUser(req.user, req.assignedRoleIds), mfaVerified: true });
});

router.post('/mfa/disable', requireAuth, async (req, res) => {
  if (req.user.role === 'admin' || req.user.role === 'hr') {
    const settings = await getSettings();
    if (mfaRequiredForPrivileged(settings)) {
      return res.status(403).json({ error: 'MFA is required by policy for privileged accounts and cannot be disabled.' });
    }
  }
  const password = String(req.body.password || '');
  const { valid } = await verifyPassword(password, req.user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });
  if (!req.user.mfaEnabled || !(await verifyCurrentMfa(req.user, req.body.currentCode))) {
    return res.status(401).json({ error: 'Enter a valid current authenticator or unused backup code to disable MFA.' });
  }

  await getCollection('users').updateOne(
    { id: req.user.id },
    { $set: { mfaEnabled: false, mfaSecretEncrypted: null, mfaBackupCodeHashes: [] } }
  );
  await logAudit({ action: 'auth.mfa_disabled', actor: req.user, targetType: 'user', targetId: req.user.id, req });
  res.json({ ok: true, message: 'MFA disabled.' });
});

// ---------------------------------------------------------------------------
// Sessions & Password Change
// ---------------------------------------------------------------------------
router.post('/logout', async (req, res) => {
  if (req.user) {
    await logAudit({ action: 'auth.logout', actor: req.user, targetType: 'user', targetId: req.user.id, req });
  }
  await clearSession(req, res);
  res.json({ ok: true });
});

router.post('/logout-all', requireAuth, async (req, res) => {
  const count = await revokeAllUserSessions(req.user.id);
  await clearSession(req, res);
  await logAudit({ action: 'auth.logout_all', actor: req.user, targetType: 'user', targetId: req.user.id, metadata: { revoked: count }, req });
  res.json({ ok: true, revokedSessions: count, message: 'Signed out from all devices.' });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');

  const pwdError = validateStrongPassword(newPassword);
  if (pwdError) return res.status(400).json({ error: pwdError });

  const { valid } = await verifyPassword(currentPassword, req.user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });

  await getCollection('users').updateOne(
    { id: req.user.id },
    { $set: { passwordHash: await hashPassword(newPassword), mustChangePassword: false } }
  );

  // Revoke all other sessions and rotate current session
  await revokeAllUserSessions(req.user.id, req.sessionDoc?.tokenHash);
  await rotateSession(req, res, req.user.id, { mfaVerified: Boolean(req.sessionDoc?.mfaVerified) });
  await logAudit({ action: 'auth.password_changed', actor: req.user, targetType: 'user', targetId: req.user.id, req });

  req.user.mustChangePassword = false;
  res.json({ ok: true, user: sanitizeUser(req.user, req.assignedRoleIds), message: 'Password updated and other sessions revoked.' });
});

router.get('/me', requireAuth, async (req, res) => {
  let applications = [];
  if (req.user.verified) {
    applications = await getCollection('applications')
      .find({ userId: req.user.id }, { projection: { storedFileName: 0, photoFileName: 0, internalNotes: 0, _id: 0 } })
      .sort({ submittedAt: -1 })
      .toArray();
  }
  res.json({
    user: sanitizeUser(req.user, req.assignedRoleIds),
    mfaVerified: Boolean(!req.user.mfaEnabled || req.sessionDoc?.mfaVerified),
    applications,
  });
});

module.exports = router;
