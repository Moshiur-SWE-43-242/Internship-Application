'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const localUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msd-about-cms-test-'));
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';
process.env.REDIS_URL = '';
process.env.SECRETS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.UPLOAD_DIR = localUploadsDir;
process.env.MALWARE_SCAN_MODE = 'off';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
process.env.ADMIN_EMAIL = 'about-admin@test.local';
process.env.ADMIN_PASSWORD = 'About@Admin2026!Strong';
process.env.ADMIN_NAME = 'About Test Admin';

const { initializeDatabase, closeDatabase, getCollection } = require('../lib/db');
const { createApp } = require('../app');

let replSet;
let app;

async function loginAs(email, password) {
  const agent = request.agent(app);
  const config = await agent.get('/api/config');
  const csrfToken = config.body.csrfToken;
  const res = await agent.post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password });
  return { agent, csrfToken, res };
}

function csrf(agent, token, method, url, body) {
  const req = agent[method](url).set('X-CSRF-Token', token);
  return body === undefined ? req : req.send(body);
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

test.before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = 'msd_about_cms_test';
  await initializeDatabase({ mongoUri: process.env.MONGODB_URI, mongoDb: process.env.MONGODB_DB, skipLegacyFile: true });
  app = createApp();
});

test.after(async () => {
  await closeDatabase();
  if (replSet) await replSet.stop();
  fs.rmSync(localUploadsDir, { recursive: true, force: true });
});

test('About CMS requires admin authorization and leaves leadership unpublished by default', async () => {
  const denied = await request(app).put('/api/admin/about/leadership/chairman').send({ status: 'published' });
  assert.equal(denied.status, 401);
  const deniedUpload = await request(app).post('/api/admin/about/images')
    .attach('image', Buffer.from('not an image'), { filename: 'bad.png', contentType: 'image/png' });
  assert.equal(deniedUpload.status, 401);
  assert.equal((await request(app).get('/api/admin/about/leadership/chairman/image')).status, 401);

  const publicBefore = await request(app).get('/api/public/about');
  assert.equal(publicBefore.status, 200);
  assert.deepEqual(publicBefore.body, {});
  assert.equal((await request(app).get('/api/brand-assets/chairman')).status, 404);
  assert.equal((await request(app).get('/api/brand-assets/viceChairman')).status, 404);

  const admin = await loginAs(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  assert.equal(admin.res.status, 200);
  const adminData = await admin.agent.get('/api/admin/about');
  assert.equal(adminData.status, 200);
  assert.deepEqual(adminData.body.departments.map((department) => department.slot), [1, 2, 3, 4]);
  assert.ok(adminData.body.departments.every((department) => !department.name && department.members.length === 0));
  assert.deepEqual(adminData.body.leadership.map((leader) => leader.name), [
    'Md Moshiur Rahaman Riat',
    'Nadia Ahmed Mithila',
  ]);
  assert.ok(adminData.body.leadership.every((leader) => typeof leader.message === 'string'));
  assert.deepEqual(adminData.body.leadership.map((leader) => leader.status), ['draft', 'draft']);
  assert.ok(adminData.body.leadership.every((leader) => leader.photoConfigured === false));
  assert.equal((await admin.agent.get('/api/admin/about/leadership/chairman/image')).status, 404);

  const badUpload = await csrf(admin.agent, admin.csrfToken, 'post', '/api/admin/about/images')
    .attach('image', Buffer.from('not an image'), { filename: 'bad.png', contentType: 'image/png' });
  assert.equal(badUpload.status, 400);
  const cannotPublishWithoutPhoto = await csrf(admin.agent, admin.csrfToken, 'put', '/api/admin/about/leadership/chairman', {
    status: 'published',
  });
  assert.equal(cannotPublishWithoutPhoto.status, 409);

  const uploadedPhoto = await csrf(admin.agent, admin.csrfToken, 'post', '/api/admin/brand-assets/chairman')
    .attach('image', makePngBuffer(), { filename: 'chairman.png', contentType: 'image/png' });
  assert.equal(uploadedPhoto.status, 201);
  app = createApp();
  const preview = await admin.agent.get('/api/admin/about/leadership/chairman/image');
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body, makePngBuffer());
  assert.equal(preview.headers['cache-control'], 'no-store');
  assert.equal(preview.headers['x-content-type-options'], 'nosniff');
  const withPhoto = await admin.agent.get('/api/admin/about');
  assert.equal(withPhoto.body.leadership.find((leader) => leader.slot === 'chairman').photoConfigured, true);
});

test('About public view only includes published content and respects ordering and non-empty departments', async () => {
  const admin = await loginAs(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const { agent, csrfToken } = admin;

  const uploadedImage = await csrf(agent, csrfToken, 'post', '/api/admin/about/images')
    .attach('image', makePngBuffer(), { filename: 'review.png', contentType: 'image/png' });
  assert.equal(uploadedImage.status, 201);
  assert.match(uploadedImage.body.image, /^brand-[0-9a-f-]{36}\.png$/i);

  const draftReview = await csrf(agent, csrfToken, 'post', '/api/admin/about/reviews', {
    name: 'Draft Person', designation: 'Reviewer', text: 'Not public', displayOrder: 1, image: uploadedImage.body.image,
  });
  assert.equal(draftReview.status, 201);
  assert.equal(draftReview.body.status, 'draft');
  assert.deepEqual((await request(app).get('/api/public/about')).body, {});
  assert.equal((await request(app).get(`/api/public/about/images/${uploadedImage.body.image}`)).status, 404);

  const review = await csrf(agent, csrfToken, 'put', `/api/admin/about/reviews/${draftReview.body.id}`, {
    ...draftReview.body, status: 'published', displayOrder: 4,
  });
  assert.equal(review.status, 200);
  app = createApp();
  const publishedImage = await request(app).get(`/api/public/about/images/${uploadedImage.body.image}`);
  assert.equal(publishedImage.status, 200);
  assert.deepEqual(publishedImage.body, makePngBuffer());
  assert.equal(publishedImage.headers['cache-control'], 'no-store');
  const secondReview = await csrf(agent, csrfToken, 'post', '/api/admin/about/reviews', {
    name: 'Earlier Person', designation: 'Reviewer', text: 'Published review', status: 'published', displayOrder: 2,
  });
  assert.equal(secondReview.status, 201);

  const emptyPublishedDept = await csrf(agent, csrfToken, 'put', '/api/admin/about/departments/1', {
    name: 'No visible content', description: '', icon: '', status: 'published', displayOrder: 1,
  });
  assert.equal(emptyPublishedDept.status, 200);
  const deptTwo = await csrf(agent, csrfToken, 'put', '/api/admin/about/departments/2', {
    name: 'Engineering', description: 'Builds useful tools', icon: 'E', status: 'published', displayOrder: 2,
  });
  assert.equal(deptTwo.status, 200);
  const deptThree = await csrf(agent, csrfToken, 'put', '/api/admin/about/departments/3', {
    name: 'People', description: 'Our people', icon: '', status: 'published', displayOrder: 1,
  });
  assert.equal(deptThree.status, 200);
  const namelessPublishedDept = await csrf(agent, csrfToken, 'put', '/api/admin/about/departments/4', {
    name: '', description: 'Must not publish without a name', icon: '', status: 'published', displayOrder: 4,
  });
  assert.equal(namelessPublishedDept.status, 400);

  const publicData = (await request(app).get('/api/public/about')).body;
  assert.deepEqual(publicData.reviews.map((item) => item.name), ['Earlier Person', 'Draft Person']);
  assert.deepEqual(publicData.departments.map((item) => item.name), ['People', 'Engineering']);
  assert.ok(publicData.departments.every((department) => department.members.length === 0));
  assert.ok(!JSON.stringify(publicData).includes('No visible content'));

  const unpublish = await csrf(agent, csrfToken, 'put', `/api/admin/about/reviews/${secondReview.body.id}`, {
    ...secondReview.body, status: 'unpublished',
  });
  assert.equal(unpublish.status, 200);
  const afterUnpublish = (await request(app).get('/api/public/about')).body;
  assert.deepEqual(afterUnpublish.reviews.map((item) => item.name), ['Draft Person']);
  const unpublishImageReview = await csrf(agent, csrfToken, 'put', `/api/admin/about/reviews/${draftReview.body.id}`, {
    ...draftReview.body, status: 'unpublished',
  });
  assert.equal(unpublishImageReview.status, 200);
  assert.equal((await request(app).get(`/api/public/about/images/${uploadedImage.body.image}`)).status, 404);

  const member = await csrf(agent, csrfToken, 'post', '/api/admin/about/departments/1/members', {
    name: 'Member One', designation: 'Engineer', status: 'published', displayOrder: 0,
  });
  assert.equal(member.status, 201);
  const departmentWithMember = (await request(app).get('/api/public/about')).body;
  assert.ok(departmentWithMember.departments.some((department) => department.name === 'No visible content'));
  assert.deepEqual(
    departmentWithMember.departments.find((department) => department.name === 'No visible content').members.map((entry) => entry.name),
    ['Member One']
  );

  const leader = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/chairman', { status: 'published' });
  assert.equal(leader.status, 200);
  const updatedLeader = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/chairman', {
    name: 'Updated Chairman',
    designation: 'Managing Director',
    message: 'A new leadership profile message.',
  });
  assert.equal(updatedLeader.status, 200);
  assert.equal(updatedLeader.body.status, 'published');
  const withLeader = (await request(app).get('/api/public/about')).body;
  assert.deepEqual(withLeader.leadership.map((entry) => [entry.name, entry.designation]), [
    ['Updated Chairman', 'Managing Director'],
  ]);
  assert.equal(withLeader.leadership[0].message, 'A new leadership profile message.');
  const adminLeader = (await agent.get('/api/admin/about')).body.leadership.find((entry) => entry.slot === 'chairman');
  assert.equal(adminLeader.name, 'Updated Chairman');
  assert.equal(adminLeader.designation, 'Managing Director');
  assert.equal(adminLeader.message, 'A new leadership profile message.');
  assert.equal(withLeader.leadership[0].imageUrl, '/api/brand-assets/chairman');
  assert.equal((await request(app).get('/api/brand-assets/chairman')).status, 200);
  assert.equal((await request(app).get('/api/brand-assets/viceChairman')).status, 404);

  const unpublishLeader = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/chairman', { status: 'unpublished' });
  assert.equal(unpublishLeader.status, 200);
  assert.ok(!(await request(app).get('/api/public/about')).body.leadership);
  assert.equal((await request(app).get('/api/brand-assets/chairman')).status, 404);

  const invalidSlot = await csrf(agent, csrfToken, 'put', '/api/admin/about/departments/5', { name: 'Invalid' });
  assert.equal(invalidSlot.status, 409);
  const invalidStatus = await csrf(agent, csrfToken, 'post', '/api/admin/about/reviews', {
    name: 'Bad', designation: 'Reviewer', text: 'Invalid', status: 'active',
  });
  assert.equal(invalidStatus.status, 400);
  const invalidLeaderName = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/chairman', {
    name: '   ',
  });
  assert.equal(invalidLeaderName.status, 400);
  const missingRequiredText = await csrf(agent, csrfToken, 'post', '/api/admin/about/reviews', {
    name: 'Bad', designation: 'Reviewer', text: '',
  });
  assert.equal(missingRequiredText.status, 400);
});

test('Published leadership appears Chairman first and Vice Chairman second', async () => {
  const { agent, csrfToken } = await loginAs(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const uploadedPhoto = await csrf(agent, csrfToken, 'post', '/api/admin/brand-assets/viceChairman')
    .attach('image', makePngBuffer(), { filename: 'vice-chairman.png', contentType: 'image/png' });
  assert.equal(uploadedPhoto.status, 201);

  const chairman = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/chairman', {
    status: 'published',
  });
  const viceChairman = await csrf(agent, csrfToken, 'put', '/api/admin/about/leadership/viceChairman', {
    status: 'published',
  });
  assert.equal(chairman.status, 200);
  assert.equal(viceChairman.status, 200);

  const leadership = (await request(app).get('/api/public/about')).body.leadership;
  assert.deepEqual(leadership.map((leader) => leader.slot), ['chairman', 'viceChairman']);
});
