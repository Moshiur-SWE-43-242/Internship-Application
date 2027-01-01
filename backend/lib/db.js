'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');
const logger = require('./logger');
const { encryptSecret, decryptSecret, isEncryptedEnvelope } = require('./crypto');
const { UPLOAD_DIR, DATA_DIR, ensureUploadDir } = require('./storage');
const { DEFAULT_ROLE_FORMS_V1 } = require('./defaultFormSeeds');

const DB_FILE = path.join(DATA_DIR, 'db.json');

const CHAIRMAN_MESSAGE =
  'At M-Square Devs, we believe the right opportunity can help a curious learner become a confident builder. Our internship program is designed to make room for questions, practical learning, and thoughtful collaboration. We invite you to bring your curiosity, integrity, and ideas—and to grow with us one meaningful project at a time.';
const MANAGING_DIRECTOR_MESSAGE =
  'Good work is built through clear communication, consistent effort, and a willingness to learn. Our team aims to give interns a welcoming environment to practice those habits, contribute to real project work, and learn from feedback. Wherever you are in your journey, we encourage you to show up with an open mind and a commitment to doing your best.';

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  ensureUploadDir();
}

function hashPasswordSync(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function defaultSeed() {
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || '');
  const adminName = String(process.env.ADMIN_NAME || 'Portal Administrator').trim();

  const rawSmtpPass = process.env.SMTP_PASS || '';
  const encryptedSmtpPass = rawSmtpPass ? encryptSecret(rawSmtpPass, 'smtp:pass') : null;

  return {
    settings: {
      companyName: 'M-Square Devs',
      tagline: 'Innovating Ideas. Building Solutions. Empowering Futures.',
      recruitmentTitle: 'Internship Recruitment 2026',
      officialEmail: 'm2devs.official@gmail.com',
      supportEmail: 'm2devs.support@gmail.com',
      location: 'Bangladesh | Global Ambitions',
      recruitmentType: 'Remote Internship',
      internshipType: 'UNPAID (No salary or stipend)',
      internshipDuration: '16 weeks',
      weeklyCommitment: '6–8 hours per week',
      targetApplicants: 'University students, freshers, and beginners interested in technology and creative fields.',
      applicationsOpen: true,
      announcementBanner: '',
      unpaidNotice:
        'This is an UNPAID, learning-focused internship designed to help university students, freshers, and beginners build real project experience. There is no salary or stipend, and submitting this application does not promise a permanent job or guarantee selection or employment.',
      aboutSummary:
        'M-Square Devs is a technology and digital solutions team committed to turning bold ideas into clean, scalable software and compelling digital experiences. Our 2026 remote internship program welcomes motivated students, freshers, and beginners to collaborate on structured learning projects across development and design.',
      chairmanMessage: CHAIRMAN_MESSAGE,
      managingDirectorMessage: MANAGING_DIRECTOR_MESSAGE,
      aboutMission:
        'To bridge the gap between academic learning and real-world software engineering & creative design through collaborative remote mentorship, modern tooling, and practical project delivery.',
      aboutVision:
        'Empowering the next generation of builders, engineers, and designers in Bangladesh and beyond to create meaningful digital solutions with global standards.',
      confirmationMessage:
        'Thank you for applying to M-Square Devs Internship Recruitment 2026!\nYour application has been successfully submitted. Our recruitment team will review your information. Shortlisted candidates may be contacted for the next stage of the selection process.\n\nStay connected with M-Square Devs.\nInnovating Ideas. Building Solutions. Empowering Futures.',
      brandAssets: {},
      mfaRequiredForPrivileged: process.env.MFA_REQUIRED_FOR_PRIVILEGED === 'true',
      emailTemplates: {
        statusUpdateSubject: 'Update on your M-Square Devs application ({{refId}})',
        statusUpdateBody: 'Your application for {{positionTitle}} has been updated to: {{status}}.\n\n{{note}}',
      },
    },
    smtp: {
      enabled: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && rawSmtpPass),
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_SECURE || 'true') === 'true',
      user: process.env.SMTP_USER || '',
      passEncrypted: encryptedSmtpPass,
      fromName: process.env.SMTP_FROM_NAME || 'M-Square Devs Recruitment',
      fromEmail: process.env.SMTP_FROM_EMAIL || 'm2devs.support@gmail.com',
    },
    roles: [
      {
        id: 'frontend',
        sectionCode: '3A',
        title: 'Frontend Development Intern',
        shortDesc: 'Build responsive, modern interfaces using HTML, CSS, JavaScript, React.js & Next.js.',
        open: true,
        status: 'published',
        openAt: null,
        closeAt: null,
        campaignName: 'Internship Recruitment 2026',
        activeFormVersion: 1,
        overview:
          'Work alongside product designers and engineers to translate Figma layouts into responsive, accessible, fast web interfaces using modern React and Next.js ecosystems.',
        requirements: [
          'Basic to intermediate knowledge of HTML5, CSS3, and modern JavaScript (ES6+).',
          'Familiarity with React.js components, props, state, and Hooks (or strong eagerness to learn).',
          'Understanding of responsive web design (Flexbox, Grid, media queries / Tailwind CSS).',
          'Basic familiarity with Git/GitHub for version control.',
          'Ability to commit 6–8 hours/week remotely and join scheduled online team check-ins.',
        ],
        preferredSkills: [
          'Exposure to Next.js App Router and TypeScript.',
          'Experience consuming REST APIs (fetch / axios).',
          'At least one mini-project or GitHub repository to showcase.',
        ],
        responsibilities: [
          'Implement responsive UI pages and reusable React components from design specs.',
          'Integrate frontend screens with backend REST APIs and handle loading/error states.',
          'Debug rendering issues and improve cross-device/mobile usability.',
          'Participate in code reviews and weekly sprint stand-ups.',
        ],
        tools: ['HTML / CSS', 'JavaScript', 'React.js', 'Next.js', 'TypeScript', 'Tailwind CSS', 'Git & GitHub'],
        outcomes: [
          'Hands-on production-style frontend workflow experience.',
          'Portfolio-ready responsive web projects.',
          'Git collaboration, debugging, and code review habits.',
        ],
      },
      {
        id: 'backend',
        sectionCode: '3B',
        title: 'Backend Development Intern',
        shortDesc: 'Develop reliable APIs, server logic, authentication, and databases with Node.js & SQL/NoSQL.',
        open: true,
        status: 'published',
        openAt: null,
        closeAt: null,
        campaignName: 'Internship Recruitment 2026',
        activeFormVersion: 1,
        overview:
          'Learn how real web applications handle data securely behind the scenes—building REST APIs, database schemas, input validation, and authentication flows.',
        requirements: [
          'Foundational knowledge of JavaScript / Node.js (or equivalent backend language).',
          'Understanding of HTTP methods (GET, POST, PUT, DELETE) and REST API basics.',
          'Awareness of SQL vs. NoSQL database concepts.',
          'Basic understanding of security hygiene (hashing passwords, hiding API keys in .env).',
          'Ability to commit 6–8 hours/week remotely and attend online team meetings.',
        ],
        preferredSkills: [
          'Familiarity with Express.js and TypeScript.',
          'Hands-on practice with PostgreSQL, MySQL, or MongoDB.',
          'Experience implementing JWT or session-based authentication.',
        ],
        responsibilities: [
          'Design and build structured REST API endpoints with clear error handling.',
          'Validate incoming requests and model relational or document database schemas.',
          'Assist with authentication, authorization, and secret management best practices.',
          'Document API endpoints clearly for frontend teammates.',
        ],
        tools: ['Node.js', 'Express.js', 'REST API', 'PostgreSQL', 'MongoDB', 'TypeScript', 'Git & Postman'],
        outcomes: [
          'Practical API design, database modeling, and backend security skills.',
          'Experience integrating servers with real client applications.',
          'Clear technical documentation and team collaboration experience.',
        ],
      },
      {
        id: 'fullstack',
        sectionCode: '3C',
        title: 'Full Stack Development Intern',
        shortDesc: 'Connect frontend interfaces with backend APIs, databases, and end-to-end authentication.',
        open: true,
        status: 'published',
        openAt: null,
        closeAt: null,
        campaignName: 'Internship Recruitment 2026',
        activeFormVersion: 1,
        overview:
          'Bridge both client and server layers by building cohesive end-to-end features—from UI forms and state management through API endpoints, validation, and persistent storage.',
        requirements: [
          'Working basics of frontend development (HTML, CSS, JavaScript, and ideally React/Next.js).',
          'Basic familiarity with backend concepts (Node.js/Express, Python, PHP, or REST APIs).',
          'Understanding of how data flows from a browser form to a database and back.',
          'Curiosity to debug across both client and server layers.',
          'Ability to commit 6–8 hours/week remotely and collaborate reliably with a team.',
        ],
        preferredSkills: [
          'Experience connecting a React/Next.js frontend to a live API.',
          'Familiarity with PostgreSQL, MongoDB, or Firebase.',
          'Basic exposure to authentication and deployment platforms.',
        ],
        responsibilities: [
          'Develop end-to-end web features covering UI, API routes, and database queries.',
          'Maintain clean data validation, error feedback, and responsive layouts.',
          'Troubleshoot integration bugs across frontend and backend codebases.',
          'Contribute actively to project planning and weekly team reviews.',
        ],
        tools: ['React.js / Next.js', 'Node.js / Express', 'REST APIs', 'PostgreSQL / MongoDB', 'Git & GitHub'],
        outcomes: [
          'End-to-end web architecture mastery.',
          'Portfolio-grade full-stack application experience.',
          'Strong debugging and cross-layer engineering discipline.',
        ],
      },
      {
        id: 'uiux',
        sectionCode: '3D',
        title: 'UI/UX Design Intern',
        shortDesc: 'Craft wireframes, interactive prototypes, and user-centered product interfaces in Figma.',
        open: true,
        status: 'published',
        openAt: null,
        closeAt: null,
        campaignName: 'Internship Recruitment 2026',
        activeFormVersion: 1,
        overview:
          'Shape intuitive digital experiences by researching user flows, sketching wireframes, designing crisp responsive interfaces, and iterating based on real feedback.',
        requirements: [
          'Familiarity with Figma (preferred) or comparable UI design tools (Adobe XD, etc.).',
          'Basic grasp of UI vs. UX principles, visual hierarchy, and spacing.',
          'Understanding of responsive layouts for mobile and desktop viewports.',
          'Openness to receiving feedback and iterating thoughtfully.',
          'Ability to commit 6–8 hours/week remotely and join design critique calls.',
        ],
        preferredSkills: [
          'Experience creating wireframes or clickable prototypes.',
          'Interest in design systems, components, and accessibility.',
          'A Figma file, Behance, Dribbble, or mini case study link.',
        ],
        responsibilities: [
          'Translate product ideas into clean user flows, wireframes, and high-fidelity mockups.',
          'Build interactive prototypes in Figma for stakeholder and team walkthroughs.',
          'Collaborate closely with developers during design handoff.',
          'Apply usability feedback to refine clarity, consistency, and mobile ergonomics.',
        ],
        tools: ['Figma', 'Adobe XD', 'Wireframing', 'Prototyping', 'Design Systems'],
        outcomes: [
          'Real-world product design and developer handoff experience.',
          'Stronger portfolio case studies backed by team collaboration.',
          'Fluency in structured feedback and iterative UX thinking.',
        ],
      },
      {
        id: 'graphic',
        sectionCode: '3E',
        title: 'Graphic & Brand Design Intern',
        shortDesc: 'Design social media visuals, banners, logos, and cohesive brand identity systems.',
        open: true,
        status: 'published',
        openAt: null,
        closeAt: null,
        campaignName: 'Internship Recruitment 2026',
        activeFormVersion: 1,
        overview:
          'Strengthen M-Square Devs’ visual voice across social channels, announcements, presentations, and brand identity assets with crisp, modern typography and color discipline.',
        requirements: [
          'Familiarity with at least one design tool: Photoshop, Illustrator, Canva, Figma, or Adobe Express.',
          'Understanding of basic typography, contrast, layout balance, and color theory.',
          'Eye for brand consistency across posts, banners, and campaigns.',
          'Professional attitude toward revisions and constructive feedback.',
          'Ability to commit 6–8 hours/week remotely and meet content schedules.',
        ],
        preferredSkills: [
          'Prior social media post, banner, or poster designs.',
          'Interest or practice in logo design and brand identity guidelines.',
          'Portfolio link (Behance, Dribbble, Google Drive, or Instagram/Figma).',
        ],
        responsibilities: [
          'Create branded social media graphics, recruitment banners, and campaign visuals.',
          'Maintain consistent use of M-Square Devs colors, logo, and typography.',
          'Prepare clean, web-optimized export assets in proper aspect ratios.',
          'Iterate swiftly on feedback while protecting visual quality.',
        ],
        tools: ['Photoshop', 'Illustrator', 'Canva', 'Figma', 'Adobe Express'],
        outcomes: [
          'Real brand communication and campaign design experience.',
          'Cohesive portfolio pieces across digital channels.',
          'Faster, cleaner production workflow and revision handling.',
        ],
      },
    ],
    users: adminEmail && adminPassword ? [
      {
        id: crypto.randomUUID(),
        name: adminName,
        firstName: adminName.split(' ')[0] || 'Admin',
        email: adminEmail,
        passwordHash: hashPasswordSync(adminPassword),
        role: 'admin',
        verified: true,
        suspended: false,
        suspendedReason: '',
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaBackupCodeHashes: [],
        mustChangePassword: true,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      },
    ] : [],
    otps: [],
    sessions: [],
    applications: [],
    outbox: [],
  };
}

let mongoClient;
let mongoDb;
let supportsTransactions = false;

function getClient() {
  if (!mongoClient) throw new Error('MongoDB is not connected.');
  return mongoClient;
}

function getCollection(name) {
  if (!mongoDb) throw new Error('MongoDB is not connected. Set MONGODB_URI and restart the server.');
  return mongoDb.collection(name);
}

/**
 * Runs an operation inside a MongoDB transaction when connected to a Replica Set / Atlas.
 * Falls back gracefully on standalone MongoDB instances (e.g., local single-node dev).
 */
async function runWithOptionalTransaction(fn) {
  if (!supportsTransactions || process.env.MONGODB_TRANSACTIONS === 'false') {
    return fn(null);
  }
  const session = getClient().startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    // Standalone server throws error code 20 (IllegalOperation) for transactions
    if (err?.code === 20 || /replica set|Transaction numbers are only allowed/i.test(err?.message || '')) {
      supportsTransactions = false;
      logger.warn('MongoDB does not support transactions (standalone); continuing without transaction');
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

function readLegacyData({ skipLegacyFile = false } = {}) {
  ensureDirs();
  if (skipLegacyFile || !fs.existsSync(DB_FILE)) {
    const seeded = defaultSeed();
    if (!seeded.users.length) {
      throw new Error('No legacy data/db.json was found. Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to bootstrap the first administrator.');
    }
    return seeded;
  }

  const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const defaults = defaultSeed();
  const users = data.users?.length ? data.users : defaults.users;
  if (!users.length) {
    throw new Error('The legacy database has no administrator. Set ADMIN_EMAIL and ADMIN_PASSWORD in .env to bootstrap one.');
  }

  // Encrypt legacy plaintext SMTP password before inserting into MongoDB
  const smtp = { ...defaults.smtp, ...(data.smtp || {}) };
  if (smtp.pass && typeof smtp.pass === 'string' && !smtp.passEncrypted) {
    smtp.passEncrypted = encryptSecret(smtp.pass, 'smtp:pass');
    delete smtp.pass;
  }

  return {
    ...defaults,
    ...data,
    settings: { ...defaults.settings, ...(data.settings || {}) },
    smtp,
    roles: (data.roles || defaults.roles).map((r) => ({
      ...r,
      status: r.status || (r.open === false ? 'closed' : 'published'),
      openAt: r.openAt || null,
      closeAt: r.closeAt || null,
      campaignName: r.campaignName || 'Internship Recruitment 2026',
      activeFormVersion: r.activeFormVersion || 1,
    })),
    users: users.map((u) => ({
      ...u,
      email: String(u.email || '').trim().toLowerCase(),
      suspended: Boolean(u.suspended),
      mfaEnabled: Boolean(u.mfaEnabled),
      mfaSecretEncrypted: u.mfaSecretEncrypted || null,
      mfaBackupCodeHashes: Array.isArray(u.mfaBackupCodeHashes) ? u.mfaBackupCodeHashes : [],
    })),
    otps: [], // Never import stale OTPs
    sessions: data.sessions || [],
    applications: data.applications || [],
    // Strip HTML from any historical OTP emails during import
    outbox: (data.outbox || []).map((e) => {
      if (['otp_verification', 'password_reset', 'mfa_code'].includes(e.category)) {
        const { html, ...safe } = e;
        return { ...safe, subject: 'Your M-Square Devs Verification Code', redacted: true };
      }
      return e;
    }),
  };
}

async function ensureIndexes() {
  const safeCreate = async (col, spec, opts) => {
    try {
      await getCollection(col).createIndex(spec, opts);
    } catch (err) {
      // Never crash or delete existing data on legacy duplicate collisions; log loudly!
      if (err.code === 11000 || err.code === 85 || err.code === 86) {
        logger.warn(`Index warning on ${col}`, { spec, error: err.message });
      } else {
        throw err;
      }
    }
  };

  await Promise.all([
    safeCreate('users', { email: 1 }, { unique: true }),
    safeCreate('users', { id: 1 }, { unique: true }),
    safeCreate('users', { role: 1 }),
    safeCreate('roles', { id: 1 }, { unique: true }),
    safeCreate('roles', { status: 1, sortOrder: 1 }),
    safeCreate('applications', { refId: 1 }, { unique: true }),
    safeCreate('applications', { userId: 1, positionId: 1 }, { unique: true }),
    safeCreate('applications', { userId: 1, submittedAt: -1 }),
    safeCreate('applications', { positionId: 1, status: 1, submittedAt: -1 }),
    safeCreate('applications', { status: 1, submittedAt: -1 }),
    safeCreate('sessions', { tokenHash: 1 }, { unique: true }),
    safeCreate('sessions', { userId: 1 }),
    safeCreate('sessions', { expiresOn: 1 }, { expireAfterSeconds: 0 }),
    safeCreate('otps', { email: 1, purpose: 1 }, { unique: true }),
    safeCreate('otps', { expiresOn: 1 }, { expireAfterSeconds: 0 }),
    safeCreate('hrAssignments', { userId: 1, roleId: 1 }, { unique: true }),
    safeCreate('hrAssignments', { roleId: 1 }),
    safeCreate('formVersions', { roleId: 1, version: 1 }, { unique: true }),
    safeCreate('formVersions', { id: 1 }, { unique: true }),
    safeCreate('aboutContent', { id: 1 }, { unique: true }),
    safeCreate('aboutContent', { kind: 1, slot: 1 }, { unique: true, partialFilterExpression: { slot: { $exists: true } } }),
    safeCreate('aboutContent', { kind: 1, status: 1, displayOrder: 1 }),
    safeCreate('aboutContent', { departmentId: 1, status: 1, displayOrder: 1 }),
    safeCreate('auditLogs', { createdAt: -1 }),
    safeCreate('auditLogs', { actorId: 1, createdAt: -1 }),
    safeCreate('auditLogs', { targetType: 1, targetId: 1, createdAt: -1 }),
    safeCreate('outbox', { sentAt: -1 }),
    safeCreate('deletionRequests', { userId: 1 }, { unique: true, partialFilterExpression: { active: true } }),
    safeCreate('deletionRequests', { status: 1, submittedAt: -1 }),
  ]);
}

async function seedDefaultFormVersions() {
  const formVersions = getCollection('formVersions');
  const roles = await getCollection('roles').find({}, { projection: { _id: 0 } }).toArray();
  const now = new Date().toISOString();

  for (const role of roles) {
    const existing = await formVersions.findOne({ roleId: role.id, version: 1 });
    if (!existing && DEFAULT_ROLE_FORMS_V1[role.id]) {
      const id = `${role.id}_v1`;
      await formVersions.insertOne({
        _id: id,
        id,
        roleId: role.id,
        version: 1,
        published: true,
        immutable: true,
        fields: DEFAULT_ROLE_FORMS_V1[role.id],
        createdBy: 'system',
        createdAt: now,
      });
    }
    if (!role.activeFormVersion || !role.status) {
      await getCollection('roles').updateOne(
        { id: role.id },
        {
          $set: {
            activeFormVersion: role.activeFormVersion || 1,
            status: role.status || (role.open === false ? 'closed' : 'published'),
            campaignName: role.campaignName || 'Internship Recruitment 2026',
            openAt: role.openAt !== undefined ? role.openAt : null,
            closeAt: role.closeAt !== undefined ? role.closeAt : null,
          },
        }
      );
    }
  }
}

/**
 * Scrubs any legacy OTP HTML/codes stored in outbox and encrypts any legacy plaintext SMTP password.
 * Safe, non-destructive, idempotent upgrade migration.
 */
async function runSecurityMigrations() {
  // 1. Encrypt plaintext SMTP password if present
  const smtpDoc = await getCollection('smtp').findOne({ _id: 'config' });
  if (smtpDoc && typeof smtpDoc.pass === 'string' && smtpDoc.pass.length > 0 && !isEncryptedEnvelope(smtpDoc.passEncrypted)) {
    const encrypted = encryptSecret(smtpDoc.pass, 'smtp:pass');
    await getCollection('smtp').updateOne(
      { _id: 'config' },
      { $set: { passEncrypted: encrypted }, $unset: { pass: '' } }
    );
    logger.info('Migrated legacy plaintext SMTP password to AES-256-GCM encrypted envelope');
  }

  // 2. Scrub OTP HTML/subjects from historical outbox entries
  const res = await getCollection('outbox').updateMany(
    { category: { $in: ['otp_verification', 'password_reset', 'mfa_code'] }, redacted: { $ne: true } },
    {
      $unset: { html: '' },
      $set: { subject: '[Redacted Verification Email]', redacted: true },
    }
  );
  if (res.modifiedCount > 0) {
    logger.info('Redacted legacy OTP email content from outbox', { count: res.modifiedCount });
  }
}

async function importLegacyData(opts = {}) {
  const metadata = getCollection('metadata');
  const migration = await metadata.findOne({ _id: 'json-import-v1' });
  if (migration?.status === 'complete') return;

  if (!migration) {
    const collectionNames = ['settings', 'smtp', 'roles', 'users', 'otps', 'sessions', 'applications', 'outbox', 'deletionRequests'];
    const counts = await Promise.all(collectionNames.map((name) => getCollection(name).countDocuments()));
    if (counts.some((count) => count > 0)) {
      await metadata.insertOne({ _id: 'json-import-v1', status: 'complete', skipped: 'db-already-populated', completedAt: new Date() });
      return;
    }
    await metadata.insertOne({ _id: 'json-import-v1', status: 'in_progress', startedAt: new Date(), source: opts.skipLegacyFile ? 'seed' : DB_FILE });
  }

  const data = readLegacyData(opts);
  const upsertDocuments = async (collectionName, documents, getId) => {
    if (!documents.length) return;
    const collection = getCollection(collectionName);
    await collection.bulkWrite(documents.map((document) => ({
      updateOne: {
        filter: { _id: getId(document) },
        update: { $setOnInsert: { ...document, _id: getId(document) } },
        upsert: true,
      },
    })));
  };

  await upsertDocuments('settings', [{ ...data.settings, id: 'site' }], () => 'site');
  await upsertDocuments('smtp', [{ ...data.smtp, id: 'config' }], () => 'config');
  await upsertDocuments('roles', data.roles.map((role, index) => ({ ...role, sortOrder: index })), (role) => role.id);
  await upsertDocuments('users', data.users, (user) => user.id);
  await upsertDocuments('sessions', data.sessions.map((session) => ({
    ...session,
    expiresOn: new Date(session.expiresAt),
  })), (session) => session.tokenHash);
  await upsertDocuments('applications', data.applications, (application) => application.refId);
  await upsertDocuments('outbox', data.outbox, (email) => email.id);
  await metadata.updateOne({ _id: 'json-import-v1' }, { $set: { status: 'complete', completedAt: new Date() } });

  logger.info('Imported legacy JSON data into MongoDB', {
    users: data.users.length,
    applications: data.applications.length,
  });
}

async function initializeDatabase(overrideConfig = {}) {
  ensureDirs();
  const uri = String(overrideConfig.mongoUri || process.env.MONGODB_URI || '').trim();
  const databaseName = String(overrideConfig.mongoDb || process.env.MONGODB_DB || '').trim();
  if (!uri || !databaseName) {
    throw new Error('MONGODB_URI and MONGODB_DB are required. Set both in the ignored .env file.');
  }

  if (mongoClient) {
    await mongoClient.close().catch(() => {});
    mongoClient = null;
    mongoDb = null;
  }

  mongoClient = new MongoClient(uri, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 10000,
  });
  await mongoClient.connect();
  mongoDb = mongoClient.db(databaseName);

  // Detect replica-set transaction support cleanly
  try {
    const hello = await mongoDb.command({ hello: 1 });
    supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    supportsTransactions = false;
  }

  await importLegacyData({ skipLegacyFile: Boolean(overrideConfig.skipLegacyFile) });
  await ensureIndexes();
  await seedDefaultFormVersions();
  await runSecurityMigrations();

  logger.info('MongoDB initialized', { database: databaseName, transactions: supportsTransactions });
}

async function closeDatabase() {
  if (mongoClient) await mongoClient.close();
  mongoClient = null;
  mongoDb = null;
  supportsTransactions = false;
}

async function pingDatabase() {
  if (!mongoDb) throw new Error('MongoDB is not connected.');
  return mongoDb.command({ ping: 1 });
}

async function getSettings() {
  const { _id, id, ...settings } = await getCollection('settings').findOne({ _id: 'site' }) || {};
  return {
    ...settings,
    chairmanMessage: settings.chairmanMessage || CHAIRMAN_MESSAGE,
    managingDirectorMessage: settings.managingDirectorMessage || MANAGING_DIRECTOR_MESSAGE,
    mfaRequiredForPrivileged: Boolean(settings.mfaRequiredForPrivileged),
    emailTemplates: settings.emailTemplates || {
      statusUpdateSubject: 'Update on your M-Square Devs application ({{refId}})',
      statusUpdateBody: 'Your application for {{positionTitle}} has been updated to: {{status}}.\n\n{{note}}',
    },
  };
}

/**
 * Reads SMTP config and decrypts password strictly in memory.
 * Environment variable SMTP_PASS overrides DB secret if set (secret manager preferred).
 */
function resolveSmtpSettings(doc, decryptedPass) {
  const envSmtpKeys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS'];
  const hasEnvironmentSmtpSettings = envSmtpKeys.some((key) => String(process.env[key] || '').trim());
  const host = String(process.env.SMTP_HOST || doc.host || '').trim();
  const user = String(process.env.SMTP_USER || doc.user || '').trim();
  const rawPort = process.env.SMTP_PORT || doc.port || 465;
  const port = Number(rawPort);
  const secure = process.env.SMTP_SECURE
    ? String(process.env.SMTP_SECURE).trim().toLowerCase() === 'true' || process.env.SMTP_SECURE === '1'
    : doc.secure !== undefined ? Boolean(doc.secure) : true;
  const explicitlyEnabled = process.env.SMTP_ENABLED;
  const enabled = explicitlyEnabled !== undefined && String(explicitlyEnabled).trim() !== ''
    ? String(explicitlyEnabled).trim().toLowerCase() === 'true' || explicitlyEnabled === '1'
    : hasEnvironmentSmtpSettings ? Boolean(host && user && decryptedPass) : Boolean(doc.enabled);

  return {
    ...doc,
    enabled,
    host,
    port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 465,
    secure,
    user,
    pass: decryptedPass,
    fromName: String(process.env.SMTP_FROM_NAME || doc.fromName || 'M-Square Devs Recruitment').trim(),
    fromEmail: String(process.env.SMTP_FROM_EMAIL || doc.fromEmail || '').trim(),
    hasPassword: Boolean(decryptedPass || doc.passEncrypted || doc.pass),
  };
}

async function getSmtp() {
  const doc = await getCollection('smtp').findOne({ _id: 'config' }) || {};
  const { _id, id, pass, passEncrypted, ...rest } = doc;
  let decryptedPass = '';

  if (process.env.SMTP_PASS) {
    decryptedPass = process.env.SMTP_PASS;
  } else if (passEncrypted) {
    try {
      decryptedPass = decryptSecret(passEncrypted, 'smtp:pass');
    } catch (err) {
      logger.error('Failed to decrypt SMTP password — check SECRETS_ENCRYPTION_KEY', { error: err.message });
    }
  } else if (typeof pass === 'string' && pass) {
    decryptedPass = pass;
  }

  return resolveSmtpSettings({ ...rest, passEncrypted, pass }, decryptedPass);
}

async function getSmtpMetadata() {
  const doc = await getCollection('smtp').findOne({ _id: 'config' }) || {};
  const smtp = await getSmtp();
  const envConfigured = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_ENABLED', 'SMTP_FROM_NAME', 'SMTP_FROM_EMAIL']
    .some((key) => String(process.env[key] || '').trim());
  return {
    enabled: smtp.enabled,
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    user: smtp.user,
    hasPassword: smtp.hasPassword,
    encryptedAtRest: Boolean(doc.passEncrypted || process.env.SMTP_PASS),
    source: envConfigured ? 'environment' : doc.passEncrypted ? 'encrypted_db' : 'none',
    fromName: smtp.fromName,
    fromEmail: smtp.fromEmail,
  };
}

async function setSettings(settings) {
  await getCollection('settings').updateOne({ _id: 'site' }, { $set: settings }, { upsert: true });
}

async function setSmtp(smtpInput) {
  const existing = await getCollection('smtp').findOne({ _id: 'config' }) || {};
  const updateDoc = {
    id: 'config',
    enabled: Boolean(smtpInput.enabled),
    host: String(smtpInput.host || '').trim(),
    port: Number(smtpInput.port || 465),
    secure: Boolean(smtpInput.secure),
    user: String(smtpInput.user || '').trim(),
    fromName: String(smtpInput.fromName || 'M-Square Devs Recruitment').trim(),
    fromEmail: String(smtpInput.fromEmail || '').trim(),
  };

  if (smtpInput.pass) {
    updateDoc.passEncrypted = encryptSecret(smtpInput.pass, 'smtp:pass');
  } else if (existing.passEncrypted) {
    updateDoc.passEncrypted = existing.passEncrypted;
  } else if (typeof existing.pass === 'string' && existing.pass) {
    updateDoc.passEncrypted = encryptSecret(existing.pass, 'smtp:pass');
  }

  await getCollection('smtp').updateOne(
    { _id: 'config' },
    { $set: updateDoc, $unset: { pass: '' } },
    { upsert: true }
  );
}

/**
 * Computes effective recruitment campaign availability using status + openAt + closeAt.
 */
function computeEffectiveRoleState(role) {
  if (!role) return { isOpen: false, effectiveStatus: 'closed' };
  const now = Date.now();
  const status = role.status || (role.open ? 'published' : 'closed');
  if (status === 'draft' || status === 'archived' || status === 'closed') {
    return { isOpen: false, effectiveStatus: status };
  }
  const openMs = role.openAt ? Date.parse(role.openAt) : null;
  const closeMs = role.closeAt ? Date.parse(role.closeAt) : null;
  if (openMs && Number.isFinite(openMs) && now < openMs) {
    return { isOpen: false, effectiveStatus: 'scheduled' };
  }
  if (closeMs && Number.isFinite(closeMs) && now > closeMs) {
    return { isOpen: false, effectiveStatus: 'closed' };
  }
  return { isOpen: true, effectiveStatus: 'published' };
}

module.exports = {
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE,
  initializeDatabase,
  closeDatabase,
  pingDatabase,
  getCollection,
  runWithOptionalTransaction,
  getSettings,
  getSmtp,
  getSmtpMetadata,
  setSettings,
  setSmtp,
  hashPasswordSync,
  computeEffectiveRoleState,
};
