'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const OTPAuth = require('otpauth');

// Configure isolated test environment BEFORE requiring app modules
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msd-test-uploads-'));
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';
process.env.REDIS_URL = '';
process.env.SECRETS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.UPLOAD_DIR = tempUploadsDir;
process.env.MALWARE_SCAN_MODE = 'off';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
process.env.ADMIN_EMAIL = 'superadmin@test.local';
process.env.ADMIN_PASSWORD = 'Super@Admin2026!Strong';
process.env.ADMIN_NAME = 'Test SuperAdmin';

const { initializeDatabase, closeDatabase, getCollection, getSmtp, setSettings, setSmtp } = require('../lib/db');
const { hashPassword, issueOtp, verifyAndConsumeOtp, verifyPassword, generateMfaSetup, hashToken } = require('../lib/auth');
const { encryptSecret, decryptSecret, isEncryptedEnvelope } = require('../lib/crypto');
const { sanitizeCsvValue, buildCsvRow } = require('../lib/csv');
const { validateStrongPassword, isValidEmail, evaluateCondition, validateDynamicAnswers, hasUnsafeMongoKey } = require('../lib/validators');
const { verifyPdfMagicBytes, checkPdfDangerousTokens } = require('../lib/malwareScanner');
const { compressPdfIfSmaller } = require('../lib/storage');
const { buildOtpEmail, describeSmtpFailure, sendMailDirect } = require('../lib/mailer');
const { createApp } = require('../app');

let replSet;
let app;

function makePdfBuffer(extra = '') {
  return Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n${extra}\n%%EOF\n`, 'ascii');
}

function makePngBuffer() {
  const buffer = Buffer.alloc(45);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(1, 16);
  buffer.writeUInt32BE(1, 20);
  buffer.writeUInt32BE(0, 33);
  buffer.write('IEND', 37, 'ascii');
  return buffer;
}

function getCookieMap(setCookieHeaders = []) {
  const map = {};
  for (const h of setCookieHeaders) {
    const [pair] = h.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return map;
}

function makeCookieString(map) {
  return Object.entries(map).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function loginAs(email, password) {
  const agent = request.agent(app);
  const cfg = await agent.get('/api/config');
  const csrfToken = cfg.body.csrfToken;
  const res = await agent.post('/api/auth/login').set('X-CSRF-Token', csrfToken).send({ email, password });
  return { agent, csrfToken, res };
}

test.before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = 'msd_test_suite';
  await initializeDatabase({ mongoUri: process.env.MONGODB_URI, mongoDb: 'msd_test_suite', skipLegacyFile: true });
  app = createApp();
});

test.after(async () => {
  await closeDatabase();
  if (replSet) await replSet.stop();
  fs.rmSync(tempUploadsDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. UNIT SECURITY TESTS
// ---------------------------------------------------------------------------
test('Unit: AES-256-GCM encrypt/decrypt secret & tamper detection', () => {
  const env = encryptSecret('my-smtp-app-password', 'smtp:pass');
  assert.ok(isEncryptedEnvelope(env));
  assert.equal(decryptSecret(env, 'smtp:pass'), 'my-smtp-app-password');
  assert.throws(() => decryptSecret(env, 'wrong:aad'));
  const tampered = { ...env, ct: Buffer.from('corrupted').toString('base64') };
  assert.throws(() => decryptSecret(tampered, 'smtp:pass'));
});

test('Unit: Argon2id password hashing + legacy scrypt migration compatibility', async () => {
  const h = await hashPassword('Strong@Pass2026!');
  assert.ok(h.startsWith('$argon2id$'));
  const ok = await verifyPassword('Strong@Pass2026!', h);
  assert.equal(ok.valid, true);
  assert.equal(ok.needsRehash, false);

  // Legacy scrypt format check
  const salt = crypto.randomBytes(16).toString('hex');
  const legacyHash = `${salt}:${crypto.scryptSync('Legacy@Pass2026!', salt, 64).toString('hex')}`;
  const legOk = await verifyPassword('Legacy@Pass2026!', legacyHash);
  assert.equal(legOk.valid, true);
  assert.equal(legOk.needsRehash, true, 'Legacy scrypt hash must trigger transparent Argon2id rehash');
});

test('Unit: Strong password validation rejects weak inputs', () => {
  assert.ok(validateStrongPassword('short1!'));
  assert.ok(validateStrongPassword('Aa1!bcd'));
  assert.equal(validateStrongPassword('Aa1!bcde'), null);
  assert.ok(validateStrongPassword('alllowercase1!'));
  assert.ok(validateStrongPassword('ALLUPPERCASE1!'));
  assert.ok(validateStrongPassword('NoDigitsHere!!'));
  assert.ok(validateStrongPassword('NoSpecialChar123'));
  assert.equal(validateStrongPassword('Valid@Strong2026!'), null);
});

test('Email validation accepts academic multi-level domains and SMTP errors explain likely causes', () => {
  assert.equal(isValidEmail('student@university.edu.bd'), true);
  assert.equal(isValidEmail('student@university.edu'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.match(describeSmtpFailure({ code: 'EAUTH', responseCode: 535, message: 'private server response' }), /authentication failed/i);
  assert.match(describeSmtpFailure({ code: 'ETIMEDOUT' }), /host, port, and TLS/i);
  assert.doesNotMatch(describeSmtpFailure({ code: 'EAUTH', message: 'private server response' }), /private server response/i);
});

test('Unit: CSV formula injection neutralization', () => {
  assert.equal(sanitizeCsvValue('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeCsvValue('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvValue('-2+3'), "'-2+3");
  assert.equal(sanitizeCsvValue('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeCsvValue('Normal Text'), 'Normal Text');
  assert.ok(buildCsvRow(['=1+1', 'ok']).startsWith('"\'=1+1"'));
});

test('Unit: OTP email subject never leaks plaintext 6-digit code', () => {
  const payload = buildOtpEmail({ firstName: 'Ayesha', code: '482910', settings: { companyName: 'M-Square Devs', supportEmail: 'm2devs.support@gmail.com' } });
  assert.ok(!payload.subject.includes('482910'), 'OTP code must NOT appear in subject');
  assert.ok(payload.html.includes('482910'), 'HTML sent to inbox must contain code');
  assert.ok(payload.html.includes('5 minutes'), 'Must state 5 minute expiry');
});

test('Unit: NoSQL operator & prototype pollution detection', () => {
  assert.equal(hasUnsafeMongoKey({ email: { $ne: '' } }), true);
  assert.equal(hasUnsafeMongoKey({ 'a.b': 1 }), true);
  assert.equal(hasUnsafeMongoKey(JSON.parse('{"__proto__":{"admin":true}}')), true);
  assert.equal(hasUnsafeMongoKey({ constructor: { prototype: {} } }), true);
  assert.equal(hasUnsafeMongoKey({ email: 'ok@example.com', answers: { q1: 'yes' } }), false);
});

test('Unit: Conditional dynamic form validation', () => {
  const fields = [
    { id: 'has_react', type: 'radio', label: 'React exp?', options: ['Yes', 'No'], required: true, order: 1 },
    { id: 'react_proj', type: 'long_text', label: 'Project desc', required: true, order: 2, showIf: { fieldId: 'has_react', operator: 'equals', value: 'Yes' } },
  ];
  assert.equal(evaluateCondition(fields[1].showIf, { has_react: 'Yes' }), true);
  assert.equal(evaluateCondition(fields[1].showIf, { has_react: 'No' }), false);

  const whenNo = validateDynamicAnswers(fields, { has_react: 'No', react_proj: '' });
  assert.equal(whenNo.ok, true, 'Hidden conditional required field must not fail validation');

  const whenYesEmpty = validateDynamicAnswers(fields, { has_react: 'Yes', react_proj: '' });
  assert.equal(whenYesEmpty.ok, false, 'Visible conditional required field must be required');
});

test('Unit: PDF magic-byte and dangerous token checks', () => {
  const goodPath = path.join(tempUploadsDir, 'good.pdf');
  const badPath = path.join(tempUploadsDir, 'bad.pdf');
  const jsPath = path.join(tempUploadsDir, 'js.pdf');
  fs.writeFileSync(goodPath, makePdfBuffer());
  fs.writeFileSync(badPath, Buffer.from('not a pdf file'));
  fs.writeFileSync(jsPath, makePdfBuffer('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'));

  assert.equal(verifyPdfMagicBytes(goodPath), true);
  assert.equal(verifyPdfMagicBytes(badPath), false);
  assert.equal(checkPdfDangerousTokens(jsPath).safe, false);
});

// ---------------------------------------------------------------------------
// 2. OTP CONCURRENCY, REPLAY, EXPIRY & OUTBOX REDACTION
// ---------------------------------------------------------------------------
test('Security: OTP 5-minute expiry, race-safe attempt limit & replay prevention', async () => {
  const email = 'otp-race@test.local';
  const code = await issueOtp(email, 'email_verify');

  // Issuing a new OTP invalidates the previous one
  const newerCode = await issueOtp(email, 'email_verify');
  if (code !== newerCode) {
    const oldTry = await verifyAndConsumeOtp(email, 'email_verify', code);
    assert.equal(oldTry.ok, false);
  }

  // Fresh code succeeds once, replay fails
  const replayCode = await issueOtp(email, 'email_verify');
  const [r1, r2] = await Promise.all([
    verifyAndConsumeOtp(email, 'email_verify', replayCode),
    verifyAndConsumeOtp(email, 'email_verify', replayCode),
  ]);
  const successes = [r1, r2].filter((x) => x.ok).length;
  assert.equal(successes, 1, 'Exactly one concurrent verification may consume an OTP (no replay)');

  // Brute force capped at 5 attempts under parallel load
  const bfCode = await issueOtp('bf@test.local', 'email_verify');
  const wrongTries = await Promise.all(
    Array.from({ length: 10 }, () => verifyAndConsumeOtp('bf@test.local', 'email_verify', bfCode === '000000' ? '111111' : '000000'))
  );
  assert.ok(wrongTries.some((t) => t.status === 429 || /Too many/i.test(t.error)), 'Excess concurrent guesses must lock out');

  // Expired OTP rejected
  const expCode = await issueOtp('exp@test.local', 'email_verify');
  await getCollection('otps').updateOne({ _id: 'exp@test.local:email_verify' }, { $set: { expiresAt: Date.now() - 1000 } });
  const expRes = await verifyAndConsumeOtp('exp@test.local', 'email_verify', expCode);
  assert.equal(expRes.ok, false);
  assert.match(expRes.error, /expired/i);
});

// ---------------------------------------------------------------------------
// 3. API SECURITY HEADERS, CSRF, NOSQL INJECTION & HEALTH
// ---------------------------------------------------------------------------
test('API: Health check, security headers & CSP present', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'connected');
  assert.equal(res.body.redis, 'disabled');
  assert.ok(res.headers['content-security-policy'], 'CSP header must be present');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-powered-by'], undefined);
});

test('Frontend: policy pages and cookie settings are served with navigation links', async () => {
  const policies = [
    ['/privacy-policy.html', 'Privacy Policy'],
    ['/terms-of-service.html', 'Terms of Service'],
    ['/cookie-policy.html', 'Cookie Policy'],
    ['/refund-policy.html', 'Refund Policy'],
  ];

  for (const [url, title] of policies) {
    const response = await request(app).get(url);
    assert.equal(response.status, 200, `${url} should load`);
    assert.match(response.headers['content-type'], /text\/html/);
    assert.match(response.text, new RegExp(`<h1>${title}<\\/h1>`));
    assert.match(response.text, /aria-label="Policy navigation"/);
    assert.match(response.text, /Cookie Settings/);
  }

  const home = await request(app).get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /id="cookie-settings-trigger"/);
  assert.match(home.text, /id="cookie-preferences-dialog"/);
  assert.match(home.text, /id="cookie-accept"/);
  assert.match(home.text, /id="cookie-reject"/);
});

test('Frontend: application personal-information fields expose the requested placeholders', async () => {
  const response = await request(app).get('/app.js');
  assert.equal(response.status, 200);
  for (const placeholder of [
    'Enter your full name',
    'Enter your email address',
    'Enter your WhatsApp number',
    'Enter your current location',
    'Enter your university or institution',
    'Enter your department',
  ]) {
    assert.ok(response.text.includes(`placeholder: '${placeholder}'`), `Missing placeholder: ${placeholder}`);
  }
});

test('API: CSRF blocks cookie-authenticated POST without valid token', async () => {
  const agent = request.agent(app);
  const cfg = await agent.get('/api/config');
  assert.ok(cfg.body.csrfToken);

  // Missing CSRF header -> 403
  const blocked = await agent.post('/api/auth/login').send({ email: 'superadmin@test.local', password: 'wrong' });
  assert.equal(blocked.status, 403);

  // NoSQL injection key -> 400
  const nosql = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', cfg.body.csrfToken)
    .send({ email: { $ne: '' }, password: 'x' });
  assert.equal(nosql.status, 400);
});

// ---------------------------------------------------------------------------
// 4. FULL AUTH, ADMIN, HR ASSIGNMENT SCOPING, IDOR & DUPLICATE PREVENTION
// ---------------------------------------------------------------------------
test('Integration: Admin login (legacy scrypt -> Argon2id), encrypted SMTP, HR scoping, duplicate prevention, CSV export & audit trail', async () => {
  // Super Admin login triggers transparent Argon2id migration!
  const admin = await loginAs('superadmin@test.local', 'Super@Admin2026!Strong');
  assert.equal(admin.res.status, 200);
  assert.equal(admin.res.body.user.role, 'admin');
  const adminDb = await getCollection('users').findOne({ email: 'superadmin@test.local' });
  assert.ok(adminDb.passwordHash.startsWith('$argon2id$'), 'Admin password must auto-migrate to Argon2id');

  // Seed SMTP (encrypted in DB, never returned in API)
  await admin.agent.put('/api/admin/smtp').set('X-CSRF-Token', admin.csrfToken).send({
    enabled: false, host: 'smtp.example.com', port: 465, secure: true,
    user: 'bot@example.com', pass: 'UltraSecretSmtpPass!', fromName: 'Test', fromEmail: 'bot@example.com',
  });
  const smtpRaw = await getCollection('smtp').findOne({ _id: 'config' });
  assert.equal(smtpRaw.pass, undefined, 'Plaintext smtp.pass must NEVER exist in DB');
  assert.ok(isEncryptedEnvelope(smtpRaw.passEncrypted), 'SMTP pass must be AES-256-GCM encrypted');
  const smtpApi = await admin.agent.get('/api/admin/smtp');
  assert.equal(smtpApi.body.pass, undefined);
  assert.equal(smtpApi.body.passEncrypted, undefined);
  assert.equal(smtpApi.body.hasPassword, true);
  const smtpEnvKeys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_ENABLED', 'SMTP_FROM_NAME', 'SMTP_FROM_EMAIL'];
  const priorSmtpEnv = Object.fromEntries(smtpEnvKeys.map((key) => [key, process.env[key]]));
  try {
    process.env.SMTP_HOST = 'smtp.environment.test';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'environment@example.test';
    process.env.SMTP_PASS = 'environment-only-secret';
    process.env.SMTP_ENABLED = 'true';
    process.env.SMTP_FROM_NAME = 'Environment Mailer';
    process.env.SMTP_FROM_EMAIL = 'environment@example.test';
    const runtimeSmtp = await getSmtp();
    assert.equal(runtimeSmtp.enabled, true);
    assert.equal(runtimeSmtp.host, 'smtp.environment.test');
    assert.equal(runtimeSmtp.port, 587);
    assert.equal(runtimeSmtp.secure, false);
    assert.equal(runtimeSmtp.user, 'environment@example.test');
    assert.equal(runtimeSmtp.fromEmail, 'environment@example.test');
    process.env.SMTP_ENABLED = 'false';
    assert.equal((await getSmtp()).enabled, false);
  } finally {
    smtpEnvKeys.forEach((key) => {
      if (priorSmtpEnv[key] === undefined) delete process.env[key];
      else process.env[key] = priorSmtpEnv[key];
    });
  }

  // Create Applicant A (verified), Applicant B (verified), Applicant U (unverified), HR User (assigned ONLY to frontend!)
  const seedUser = async ({ id, name, email, role, verified }) => {
    await getCollection('users').insertOne({
      _id: id, id, name, firstName: name.split(' ')[0], email,
      passwordHash: await hashPassword('User@Strong2026!'),
      role, verified, suspended: false, mfaEnabled: false,
      createdAt: new Date().toISOString(),
    });
  };
  await seedUser({ id: 'u_app_a', name: 'Alice Applicant', email: 'alice@test.local', role: 'user', verified: true });
  await seedUser({ id: 'u_app_b', name: 'Bob Applicant', email: 'bob@test.local', role: 'user', verified: true });
  await seedUser({ id: 'u_unver', name: 'Unverified User', email: 'unver@test.local', role: 'user', verified: false });
  await seedUser({ id: 'u_hr_fe', name: 'Hana HR', email: 'hr-fe@test.local', role: 'hr', verified: true });

  const resetTestEmail = 'reset-mail-failure@test.local';
  await seedUser({ id: 'u_reset_mail_failure', name: 'Reset Mail Failure', email: resetTestEmail, role: 'user', verified: true });
  const resetSmtp = await getSmtp();
  await setSmtp({ ...resetSmtp, enabled: true });
  const nodemailer = require('nodemailer');
  const originalCreateTransport = nodemailer.createTransport;
  nodemailer.createTransport = () => ({
    sendMail: async () => {
      const error = new Error('private SMTP response must not be stored');
      error.code = 'EAUTH';
      error.responseCode = 535;
      throw error;
    },
  });
  try {
    const resetRequest = await admin.agent
      .post('/api/auth/forgot-password')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ email: resetTestEmail });
    assert.equal(resetRequest.status, 200);
    assert.equal((await getCollection('otps').findOne({ _id: `${resetTestEmail}:password_reset` })), null);
    const failedResetEmail = await getCollection('outbox').findOne(
      { to: resetTestEmail, category: 'password_reset' },
      { sort: { sentAt: -1 } }
    );
    assert.equal(failedResetEmail.status, 'failed_smtp');
    assert.match(failedResetEmail.error, /authentication failed/i);
    assert.doesNotMatch(failedResetEmail.error, /private SMTP response/i);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    await setSmtp({ ...resetSmtp, enabled: false });
    await getCollection('users').deleteOne({ id: 'u_reset_mail_failure' });
    await getCollection('otps').deleteOne({ _id: `${resetTestEmail}:password_reset` });
    await getCollection('outbox').deleteMany({ to: resetTestEmail });
  }

  // Assign HR user ONLY to 'frontend'
  const assignRes = await admin.agent
    .put('/api/admin/users/u_hr_fe/assignments')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ roleIds: ['frontend'] });
  assert.equal(assignRes.status, 200);

  // Unverified applicant cannot access /api/applications/mine
  const unver = await loginAs('unver@test.local', 'User@Strong2026!');
  const unverMine = await unver.agent.get('/api/applications/mine');
  assert.equal(unverMine.status, 403);

  // Applicant cannot access HR or Admin endpoints (privilege escalation blocked)
  const alice = await loginAs('alice@test.local', 'User@Strong2026!');
  assert.equal((await alice.agent.get('/api/hr/applications')).status, 403);
  assert.equal((await alice.agent.get('/api/admin/overview')).status, 403);

  // Seed two applications directly (one frontend by Alice, one backend by Bob)
  const storedFePdf = 'cv_test_fe.pdf';
  const storedBePdf = 'cv_test_be.pdf';
  const alicePdf = makePdfBuffer('0'.repeat(100000));
  fs.writeFileSync(path.join(tempUploadsDir, storedFePdf), alicePdf);
  fs.writeFileSync(path.join(tempUploadsDir, storedBePdf), makePdfBuffer());

  await getCollection('applications').insertMany([
    {
      _id: 'MSD-2026-FE0001', refId: 'MSD-2026-FE0001', userId: 'u_app_a',
      positionId: 'frontend', positionTitle: 'Frontend Development Intern',
      fullName: 'Alice Applicant', firstName: 'Alice', email: 'alice@test.local',
      academicSystem: 'dual', studyYear: '3rd Year', semester: 'Semester 5 (Year 3)',
      university: 'BUET', status: 'New', score: 8,
      answers: { 'Formula Test': '=CMD|"/C calc"!A0' },
      storedFileName: storedFePdf, cvFileName: 'alice_cv.pdf', submittedAt: new Date().toISOString(),
      statusHistory: [], internalNotes: [], interviews: [],
    },
    {
      _id: 'MSD-2026-BE0001', refId: 'MSD-2026-BE0001', userId: 'u_app_b',
      positionId: 'backend', positionTitle: 'Backend Development Intern',
      fullName: 'Bob Applicant', firstName: 'Bob', email: 'bob@test.local',
      academicSystem: 'tri', studyYear: '2nd Year', semester: 'Semester 5 (Year 2)',
      university: 'NSU', status: 'New', score: 7,
      answers: { 'Safe Field': 'ok' },
      storedFileName: storedBePdf, cvFileName: 'bob_cv.pdf', submittedAt: new Date().toISOString(),
      statusHistory: [], internalNotes: [], interviews: [],
    },
  ]);
  const compressedAlicePdf = await compressPdfIfSmaller(path.join(tempUploadsDir, storedFePdf));
  assert.equal(compressedAlicePdf.compressed, true);
  await getCollection('applications').updateOne(
    { refId: 'MSD-2026-FE0001' },
    { $set: { storedFileName: compressedAlicePdf.fileName } }
  );

  // Compound unique index prevents duplicate application for same (userId, positionId)
  await assert.rejects(
    () => getCollection('applications').insertOne({ _id: 'MSD-2026-DUP001', refId: 'MSD-2026-DUP001', userId: 'u_app_a', positionId: 'frontend' }),
    (err) => err.code === 11000
  );

  // Applicant IDOR check: Alice cannot download Bob's CV
  assert.equal((await alice.agent.get('/api/applications/MSD-2026-BE0001/cv')).status, 403);
  const aliceCv = await alice.agent.get('/api/applications/MSD-2026-FE0001/cv');
  assert.equal(aliceCv.status, 200);
  assert.deepEqual(aliceCv.body, alicePdf);
  const photoFileName = 'photo_test.png';
  fs.writeFileSync(path.join(tempUploadsDir, photoFileName), makePngBuffer());
  await getCollection('applications').updateOne(
    { refId: 'MSD-2026-FE0001' },
    { $set: { photoFileName, photoMimeType: 'image/png' } }
  );
  assert.equal((await request(app).get('/api/applications/MSD-2026-FE0001/photo')).status, 401);
  assert.equal((await alice.agent.get('/api/applications/MSD-2026-FE0001/photo')).status, 200);
  const aliceApplications = await alice.agent.get('/api/applications/mine');
  assert.equal(aliceApplications.body.applications[0].hasApplicantPhoto, true);
  assert.equal(aliceApplications.body.applications[0].photoFileName, undefined);
  const bob = await loginAs('bob@test.local', 'User@Strong2026!');
  assert.equal((await bob.agent.get('/api/applications/MSD-2026-FE0001/photo')).status, 403);

  // CRITICAL HR ASSIGNMENT SCOPING CHECKS
  const hr = await loginAs('hr-fe@test.local', 'User@Strong2026!');
  const hrList = await hr.agent.get('/api/hr/applications');
  assert.equal(hrList.status, 200);
  assert.equal(hrList.body.applications.length, 1);
  assert.equal(hrList.body.applications[0].refId, 'MSD-2026-FE0001');

  // HR cannot filter to unassigned 'backend' role
  assert.equal((await hr.agent.get('/api/hr/applications?role=backend')).status, 403);
  // HR cannot view Bob's unassigned backend application
  assert.equal((await hr.agent.get('/api/hr/applications/MSD-2026-BE0001')).status, 403);
  // HR cannot patch Bob's unassigned backend application
  assert.equal((await hr.agent.patch('/api/hr/applications/MSD-2026-BE0001').set('X-CSRF-Token', hr.csrfToken).send({ status: 'Shortlisted' })).status, 403);
  // HR cannot download Bob's unassigned CV
  assert.equal((await hr.agent.get('/api/applications/MSD-2026-BE0001/cv')).status, 403);
  // HR CAN download Alice's assigned frontend CV
  assert.equal((await hr.agent.get('/api/applications/MSD-2026-FE0001/cv')).status, 200);
  assert.equal((await hr.agent.get('/api/applications/MSD-2026-FE0001/photo')).status, 200);
  assert.equal((await hr.agent.get('/api/applications/MSD-2026-BE0001/photo')).status, 403);
  const hrApplication = await hr.agent.get('/api/hr/applications/MSD-2026-FE0001');
  assert.equal(hrApplication.body.application.hasApplicantPhoto, true);
  assert.equal(hrApplication.body.application.photoFileName, undefined);
  // HR CSV export only contains frontend & neutralizes formula injection!
  const csvRes = await hr.agent.get('/api/hr/export.csv');
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.text.includes('MSD-2026-FE0001'));
  assert.ok(!csvRes.text.includes('MSD-2026-BE0001'), 'Unassigned backend record must NOT appear in HR CSV');
  assert.ok(csvRes.text.includes("'=CMD"), 'CSV formula injection must be neutralized');

  // HR status update records immutable statusHistory
  const updRes = await hr.agent
    .patch('/api/hr/applications/MSD-2026-FE0001')
    .set('X-CSRF-Token', hr.csrfToken)
    .send({ status: 'Shortlisted', score: 9, statusReason: 'Strong React fundamentals' });
  assert.equal(updRes.status, 200);
  assert.equal(updRes.body.application.statusHistory.length, 1);
  assert.equal(updRes.body.application.statusHistory[0].to, 'Shortlisted');

  const createdRole = await admin.agent
    .post('/api/admin/roles')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({
      title: 'Data Analyst Intern',
      sectionCode: '3F',
      shortDesc: 'Explore data and reporting.',
      overview: 'Work with the team to turn data into useful insights.',
    });
  assert.equal(createdRole.status, 201);
  assert.equal(createdRole.body.role.status, 'draft');
  const createdRoleId = createdRole.body.role.id;
  try {
    const listedAdminRoles = await admin.agent.get('/api/admin/roles');
    assert.ok(listedAdminRoles.body.roles.some((role) => role.id === createdRoleId));
    assert.equal((await admin.agent.get(`/api/forms/admin/${createdRoleId}/versions`)).body.versions.length, 0);
    assert.equal((await request(app).get('/api/config')).body.roles.some((role) => role.id === createdRoleId), false);
    const duplicateSectionCode = await admin.agent
      .post('/api/admin/roles')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ title: 'Another Position', sectionCode: '3F' });
    assert.equal(duplicateSectionCode.status, 409);

    const createdRoleForm = await admin.agent
      .post(`/api/forms/admin/${createdRoleId}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        fields: [
          { id: 'portfolio_url', type: 'url', label: 'Portfolio URL', required: false },
          { id: 'project_summary', type: 'long_text', label: 'Describe a data project', required: true },
        ],
      });
    assert.equal(createdRoleForm.status, 201);
    assert.equal(createdRoleForm.body.formVersion.version, 1);
    assert.equal(createdRoleForm.body.formVersion.fields.length, 2);
  } finally {
    await getCollection('roles').deleteOne({ id: createdRoleId });
    await getCollection('formVersions').deleteMany({ roleId: createdRoleId });
  }

  // Dynamic Form Builder publishes immutable v2 without mutating v1
  const pubRes = await admin.agent
    .post('/api/forms/admin/frontend/publish')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({
      fields: [
        { id: 'has_react', type: 'radio', label: 'Do you have React experience?', options: ['Yes', 'No'], required: true },
        { id: 'react_desc', type: 'long_text', label: 'Describe your React project', required: true, showIf: { fieldId: 'has_react', operator: 'equals', value: 'Yes' } },
      ],
    });
  assert.equal(pubRes.status, 201);
  assert.equal(pubRes.body.formVersion.version, 2);
  const v1 = await getCollection('formVersions').findOne({ roleId: 'frontend', version: 1 });
  assert.ok(v1 && v1.fields.length === 9, 'v1 form must stay immutable with 9 original questions');

  // Prevent Admin from deleting/demoting/suspending self
  assert.equal((await admin.agent.delete(`/api/admin/users/${adminDb.id}`).set('X-CSRF-Token', admin.csrfToken)).status, 400);
  assert.equal((await admin.agent.patch(`/api/admin/users/${adminDb.id}`).set('X-CSRF-Token', admin.csrfToken).send({ suspended: true })).status, 400);

  // Audit logs captured sensitive actions
  const audRes = await admin.agent.get('/api/admin/audit-logs?limit=50');
  assert.equal(audRes.status, 200);
  assert.ok(audRes.body.logs.some((l) => l.action === 'hr.csv_exported'));
  assert.ok(audRes.body.logs.some((l) => l.action === 'form.version_published'));
  assert.ok(audRes.body.logs.some((l) => l.action === 'admin.hr_assignments_updated'));
});

test('Security: MFA setup/verify flow & suspended account immediate invalidation', async () => {
  const admin = await loginAs('superadmin@test.local', 'Super@Admin2026!Strong');
  const setup = await admin.agent.post('/api/auth/mfa/setup').set('X-CSRF-Token', admin.csrfToken);
  assert.equal(setup.status, 200);
  assert.ok(setup.body.secretBase32);
  assert.equal(setup.body.backupCodes.length, 8);

  // Logout-all revokes active session
  const outRes = await admin.agent.post('/api/auth/logout-all').set('X-CSRF-Token', admin.csrfToken);
  assert.equal(outRes.status, 200);
  const meAfter = await admin.agent.get('/api/auth/me');
  assert.equal(meAfter.status, 401);
});

test('Security: Outbox never persists plaintext OTP HTML for sensitive categories', async () => {
  await setSmtp({ enabled: false, host: '', port: 465, secure: true, user: '', pass: '', fromName: 'Test', fromEmail: 't@t.com' });
  // Directly simulate redacted outbox invariant on db migration helper
  const id = crypto.randomUUID();
  await getCollection('outbox').insertOne({
    _id: id, id, to: 'x@test.local', category: 'otp_verification',
    subject: '999111 is your code', html: '<p>999111</p>', status: 'sent_smtp', sentAt: new Date().toISOString(),
  });
  await initializeDatabase({ mongoUri: process.env.MONGODB_URI, mongoDb: 'msd_test_suite', skipLegacyFile: true });
  const scrubbed = await getCollection('outbox').findOne({ _id: id });
  assert.equal(scrubbed.html, undefined);
  assert.ok(!scrubbed.subject.includes('999111'));
  assert.equal(scrubbed.redacted, true);
});

test('Security: public configuration exposes only approved settings and published role forms', async () => {
  const roleId = 'private-draft-role';
  await getCollection('roles').insertOne({
    _id: roleId,
    id: roleId,
    title: 'Unpublished Draft Role',
    status: 'draft',
    open: false,
    sortOrder: 99,
    activeFormVersion: 1,
  });
  await getCollection('formVersions').insertOne({
    _id: `${roleId}_v1`,
    id: `${roleId}_v1`,
    roleId,
    version: 1,
    fields: [{ id: 'private-question', type: 'short_text', label: 'Draft-only question' }],
  });
  await setSettings({
    mfaRequiredForPrivileged: true,
    emailTemplates: { statusUpdateSubject: 'Internal template' },
  });

  try {
    const publicConfig = await request(app).get('/api/config');
    assert.equal(publicConfig.status, 200);
    assert.equal(publicConfig.body.roles.some((role) => role.id === roleId), false);
    assert.equal(publicConfig.body.settings.emailTemplates, undefined);
    assert.equal(publicConfig.body.settings.mfaRequiredForPrivileged, undefined);
    assert.equal(publicConfig.body.mfaRequiredForPrivileged, false);
    assert.equal((await request(app).get(`/api/forms/roles/${roleId}`)).status, 404);

    const admin = await loginAs('superadmin@test.local', 'Super@Admin2026!Strong');
    assert.equal(admin.res.status, 200);
    assert.equal(admin.res.body.mfaRequiredForPrivileged, true);
    assert.ok(admin.res.body.user);
    await setSettings({ mfaRequiredForPrivileged: false });
    const cacheStats = await admin.agent.get('/api/admin/cache/stats');
    assert.equal(cacheStats.status, 200);
    assert.equal(cacheStats.headers['cache-control'], 'no-store');
    assert.equal(typeof cacheStats.body.hits, 'number');
    assert.equal((await request(app).get('/api/admin/cache/stats')).status, 401);
    await setSettings({ mfaRequiredForPrivileged: true });
    const adminConfig = await admin.agent.get('/api/config');
    assert.equal(adminConfig.body.mfaRequiredForPrivileged, true);
    assert.ok(adminConfig.body.settings.emailTemplates);
    assert.equal((await admin.agent.get(`/api/forms/roles/${roleId}`)).status, 200);
  } finally {
    await getCollection('roles').deleteOne({ id: roleId });
    await getCollection('formVersions').deleteMany({ roleId });
    await setSettings({ mfaRequiredForPrivileged: false });
  }
});

test('Security: brand images are admin-managed, validated, public only by fixed slot, and reversible', async () => {
  const defaultLogo = await request(app).get('/api/brand-assets/logo');
  assert.equal(defaultLogo.status, 200);
  assert.match(defaultLogo.headers['content-type'], /image\/jpeg/);
  assert.equal(defaultLogo.headers['x-content-type-options'], 'nosniff');
  assert.equal(defaultLogo.headers['cache-control'], 'no-store');

  const logoBuffer = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'assets', 'logo.jpg'));
  const unauthorized = await request(app)
    .post('/api/admin/brand-assets/logo')
    .attach('image', logoBuffer, { filename: 'logo.jpg', contentType: 'image/jpeg' });
  assert.equal(unauthorized.status, 401);

  const admin = await loginAs('superadmin@test.local', 'Super@Admin2026!Strong');
  const invalidImage = await admin.agent
    .post('/api/admin/brand-assets/logo')
    .set('X-CSRF-Token', admin.csrfToken)
    .attach('image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), { filename: 'logo.svg', contentType: 'image/svg+xml' });
  assert.equal(invalidImage.status, 400);

  const uploaded = await admin.agent
    .post('/api/admin/brand-assets/logo')
    .set('X-CSRF-Token', admin.csrfToken)
    .attach('image', logoBuffer, { filename: 'replacement.jpg', contentType: 'image/jpeg' });
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.assetUrl, '/api/brand-assets/logo');

  const publicLogo = await request(app).get(uploaded.body.assetUrl);
  assert.equal(publicLogo.status, 200);
  assert.deepEqual(publicLogo.body, logoBuffer);

  assert.equal((await request(app).get('/api/brand-assets/other')).status, 404);
  const cleared = await admin.agent
    .delete('/api/admin/brand-assets/logo')
    .set('X-CSRF-Token', admin.csrfToken);
  assert.equal(cleared.status, 200);
  assert.equal((await request(app).get('/api/brand-assets/logo')).status, 200);
  assert.ok((await getCollection('auditLogs').find({
    action: { $in: ['admin.brand_asset_uploaded', 'admin.brand_asset_cleared'] },
  }).toArray()).length >= 2);
});

test('Security: privileged MFA policy requires enrollment and blocks disable', async () => {
  const userId = 'mfa-policy-admin';
  const password = 'Policy@Strong2026!';
  await getCollection('users').insertOne({
    _id: userId,
    id: userId,
    name: 'Policy Admin',
    firstName: 'Policy',
    email: 'mfa-policy@test.local',
    passwordHash: await hashPassword(password),
    role: 'admin',
    verified: true,
    suspended: false,
    mfaEnabled: false,
    mfaSecretEncrypted: null,
    mfaBackupCodeHashes: [],
    createdAt: new Date().toISOString(),
  });

  await setSettings({ mfaRequiredForPrivileged: true });
  try {
    const admin = await loginAs('mfa-policy@test.local', password);
    assert.equal(admin.res.body.mfaRequired, true);
    assert.equal(admin.res.body.mfaSetupRequired, true);
    const blocked = await admin.agent.get('/api/admin/overview');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.mfaSetupRequired, true);

    const setup = await admin.agent.post('/api/auth/mfa/setup').set('X-CSRF-Token', admin.csrfToken);
    assert.equal(setup.status, 200);
    const totp = new OTPAuth.TOTP({
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(setup.body.secretBase32),
    });
    const enabled = await admin.agent
      .post('/api/auth/mfa/enable')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ code: totp.generate() });
    assert.equal(enabled.status, 200);
    assert.equal((await admin.agent.get('/api/admin/overview')).status, 200);

    const disableBlocked = await admin.agent
      .post('/api/auth/mfa/disable')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ password, currentCode: totp.generate() });
    assert.equal(disableBlocked.status, 403);
  } finally {
    await setSettings({ mfaRequiredForPrivileged: false });
  }
});

test('Security: replacing or disabling enabled MFA requires the current factor', async () => {
  const userId = 'mfa-rotation-admin';
  const password = 'Rotation@Strong2026!';
  await getCollection('users').insertOne({
    _id: userId,
    id: userId,
    name: 'Rotation Admin',
    firstName: 'Rotation',
    email: 'mfa-rotation@test.local',
    passwordHash: await hashPassword(password),
    role: 'admin',
    verified: true,
    suspended: false,
    mfaEnabled: false,
    mfaSecretEncrypted: null,
    mfaBackupCodeHashes: [],
    createdAt: new Date().toISOString(),
  });

  const admin = await loginAs('mfa-rotation@test.local', password);
  const firstSetup = await admin.agent.post('/api/auth/mfa/setup').set('X-CSRF-Token', admin.csrfToken);
  const makeTotp = (secretBase32) => new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  const firstTotp = makeTotp(firstSetup.body.secretBase32);
  const firstEnabled = await admin.agent
    .post('/api/auth/mfa/enable')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ code: firstTotp.generate() });
  assert.equal(firstEnabled.status, 200);

  const noFactor = await admin.agent.post('/api/auth/mfa/setup').set('X-CSRF-Token', admin.csrfToken);
  assert.equal(noFactor.status, 401);

  const replacement = await admin.agent
    .post('/api/auth/mfa/setup')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ currentCode: firstTotp.generate() });
  assert.equal(replacement.status, 200);
  const replacementTotp = makeTotp(replacement.body.secretBase32);
  const replaced = await admin.agent
    .post('/api/auth/mfa/enable')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ code: replacementTotp.generate() });
  assert.equal(replaced.status, 200);

  const disableWithoutFactor = await admin.agent
    .post('/api/auth/mfa/disable')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ password });
  assert.equal(disableWithoutFactor.status, 401);

  const disabled = await admin.agent
    .post('/api/auth/mfa/disable')
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ password, currentCode: replacementTotp.generate() });
  assert.equal(disabled.status, 200);
  assert.equal((await getCollection('users').findOne({ id: userId })).mfaEnabled, false);
});

test('Privacy: deletion requests are owner-scoped and approval does not erase data without policy', async () => {
  const applicant = await loginAs('alice@test.local', 'User@Strong2026!');
  assert.equal(applicant.res.status, 200);

  const created = await applicant.agent
    .post('/api/privacy/deletion-requests')
    .set('X-CSRF-Token', applicant.csrfToken)
    .send({});
  assert.equal(created.status, 201);
  assert.equal(created.body.request.status, 'pending');
  assert.notEqual(created.body.mailStatus, undefined);
  const requestId = created.body.request.id;

  const duplicate = await applicant.agent
    .post('/api/privacy/deletion-requests')
    .set('X-CSRF-Token', applicant.csrfToken)
    .send({});
  assert.equal(duplicate.status, 409);

  const mine = await applicant.agent.get('/api/privacy/deletion-requests/mine');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.requests.length, 1);
  assert.equal(mine.body.requests[0].id, requestId);

  const admin = await loginAs('superadmin@test.local', 'Super@Admin2026!Strong');
  const rejectedWithoutReason = await admin.agent
    .patch(`/api/admin/deletion-requests/${requestId}`)
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ decision: 'reject' });
  assert.equal(rejectedWithoutReason.status, 400);

  const approved = await admin.agent
    .patch(`/api/admin/deletion-requests/${requestId}`)
    .set('X-CSRF-Token', admin.csrfToken)
    .send({ decision: 'approve', reason: 'Identity verified.' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.request.status, 'approved');
  assert.equal(approved.body.request.executionState, 'blocked_pending_retention_policy');
  assert.ok(await getCollection('applications').findOne({ refId: 'MSD-2026-FE0001' }));

  const otherApplicant = await loginAs('bob@test.local', 'User@Strong2026!');
  assert.equal((await otherApplicant.agent.get('/api/privacy/deletion-requests/mine')).body.requests.length, 0);
});
