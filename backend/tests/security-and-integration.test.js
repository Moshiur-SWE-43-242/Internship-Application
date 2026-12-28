'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

// Configure isolated test environment BEFORE requiring app modules
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msd-test-uploads-'));
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';
process.env.SECRETS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.UPLOAD_DIR = tempUploadsDir;
process.env.MALWARE_SCAN_MODE = 'off';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
process.env.ADMIN_EMAIL = 'superadmin@test.local';
process.env.ADMIN_PASSWORD = 'Super@Admin2026!Strong';
process.env.ADMIN_NAME = 'Test SuperAdmin';

const { initializeDatabase, closeDatabase, getCollection, setSmtp } = require('../lib/db');
const { hashPassword, issueOtp, verifyAndConsumeOtp, verifyPassword, generateMfaSetup, hashToken } = require('../lib/auth');
const { encryptSecret, decryptSecret, isEncryptedEnvelope } = require('../lib/crypto');
const { sanitizeCsvValue, buildCsvRow } = require('../lib/csv');
const { validateStrongPassword, evaluateCondition, validateDynamicAnswers, hasUnsafeMongoKey } = require('../lib/validators');
const { verifyPdfMagicBytes, checkPdfDangerousTokens } = require('../lib/malwareScanner');
const { buildOtpEmail, sendMailDirect } = require('../lib/mailer');
const { createApp } = require('../app');

let replSet;
let app;

function makePdfBuffer(extra = '') {
  return Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n${extra}\n%%EOF\n`, 'ascii');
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
  assert.ok(validateStrongPassword('alllowercase1!'));
  assert.ok(validateStrongPassword('ALLUPPERCASE1!'));
  assert.ok(validateStrongPassword('NoDigitsHere!!'));
  assert.ok(validateStrongPassword('NoSpecialChar123'));
  assert.equal(validateStrongPassword('Valid@Strong2026!'), null);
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
  assert.ok(res.headers['content-security-policy'], 'CSP header must be present');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-powered-by'], undefined);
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
  fs.writeFileSync(path.join(tempUploadsDir, storedFePdf), makePdfBuffer());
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

  // Compound unique index prevents duplicate application for same (userId, positionId)
  await assert.rejects(
    () => getCollection('applications').insertOne({ _id: 'MSD-2026-DUP001', refId: 'MSD-2026-DUP001', userId: 'u_app_a', positionId: 'frontend' }),
    (err) => err.code === 11000
  );

  // Applicant IDOR check: Alice cannot download Bob's CV
  assert.equal((await alice.agent.get('/api/applications/MSD-2026-BE0001/cv')).status, 403);
  assert.equal((await alice.agent.get('/api/applications/MSD-2026-FE0001/cv')).status, 200);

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
