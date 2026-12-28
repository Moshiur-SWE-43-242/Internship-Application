'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const CHAIRMAN_MESSAGE =
  'At M-Square Devs, we believe the right opportunity can help a curious learner become a confident builder. Our internship program is designed to make room for questions, practical learning, and thoughtful collaboration. We invite you to bring your curiosity, integrity, and ideas—and to grow with us one meaningful project at a time.';
const MANAGING_DIRECTOR_MESSAGE =
  'Good work is built through clear communication, consistent effort, and a willingness to learn. Our team aims to give interns a welcoming environment to practice those habits, contribute to real project work, and learn from feedback. Wherever you are in your journey, we encourage you to show up with an open mind and a commitment to doing your best.';

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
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
    },
    smtp: {
      enabled: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_SECURE || 'true') === 'true',
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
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
        mustChangePassword: true,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      },
    ] : [],
    otps: [],        // { email, codeHash, expiresAt, attempts, createdAt, lastSentAt }
    sessions: [],    // { tokenHash, userId, expiresAt, createdAt }
    applications: [], // submitted applications
    outbox: [],      // saved emails (always logs metadata; keeps full HTML for local preview / admin audit)
  };
}

let mongoClient;
let mongoDb;

function getCollection(name) {
  if (!mongoDb) throw new Error('MongoDB is not connected. Set MONGODB_URI and restart the server.');
  return mongoDb.collection(name);
}

function readLegacyData() {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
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
  return {
    ...defaults,
    ...data,
    settings: { ...defaults.settings, ...(data.settings || {}) },
    smtp: { ...defaults.smtp, ...(data.smtp || {}) },
    roles: data.roles || defaults.roles,
    users,
    otps: data.otps || [],
    sessions: data.sessions || [],
    applications: data.applications || [],
    outbox: data.outbox || [],
  };
}

async function importLegacyData() {
  const metadata = getCollection('metadata');
  const migration = await metadata.findOne({ _id: 'json-import-v1' });
  if (migration?.status === 'complete') return;

  if (!migration) {
    const collectionNames = ['settings', 'smtp', 'roles', 'users', 'otps', 'sessions', 'applications', 'outbox'];
    const counts = await Promise.all(collectionNames.map((name) => getCollection(name).countDocuments()));
    if (counts.some((count) => count > 0)) {
      throw new Error('The configured MongoDB database is not empty. Automatic JSON import was stopped to avoid mixing datasets; choose an empty database or migrate its records manually.');
    }
    await metadata.insertOne({ _id: 'json-import-v1', status: 'in_progress', startedAt: new Date(), source: DB_FILE });
  }

  const data = readLegacyData();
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
  await upsertDocuments('otps', data.otps.map((otp) => ({
    ...otp,
    expiresOn: new Date(otp.expiresAt),
  })), (otp) => otp.email);
  await upsertDocuments('sessions', data.sessions.map((session) => ({
    ...session,
    expiresOn: new Date(session.expiresAt),
  })), (session) => session.tokenHash);
  await upsertDocuments('applications', data.applications, (application) => application.refId);
  await upsertDocuments('outbox', data.outbox, (email) => email.id);
  await metadata.updateOne({ _id: 'json-import-v1' }, { $set: { status: 'complete', completedAt: new Date() } });

  console.log(`[DB] Imported legacy JSON data into MongoDB (${data.users.length} users, ${data.applications.length} applications).`);
}

async function initializeDatabase() {
  ensureDirs();
  const uri = String(process.env.MONGODB_URI || '').trim();
  const databaseName = String(process.env.MONGODB_DB || '').trim();
  if (!uri || !databaseName) {
    throw new Error('MONGODB_URI and MONGODB_DB are required. Set both in the ignored .env file.');
  }

  mongoClient = new MongoClient(uri);
  await mongoClient.connect();
  mongoDb = mongoClient.db(databaseName);

  await Promise.all([
    getCollection('users').createIndex({ email: 1 }, { unique: true }),
    getCollection('roles').createIndex({ id: 1 }, { unique: true }),
    getCollection('applications').createIndex({ refId: 1 }, { unique: true }),
    getCollection('applications').createIndex({ userId: 1, submittedAt: -1 }),
    getCollection('applications').createIndex({ positionId: 1, status: 1 }),
    getCollection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    getCollection('sessions').createIndex({ expiresOn: 1 }, { expireAfterSeconds: 0 }),
    getCollection('otps').createIndex({ email: 1 }, { unique: true }),
    getCollection('otps').createIndex({ expiresOn: 1 }, { expireAfterSeconds: 0 }),
    getCollection('outbox').createIndex({ sentAt: -1 }),
  ]);

  await importLegacyData();
}

async function closeDatabase() {
  if (mongoClient) await mongoClient.close();
  mongoClient = null;
  mongoDb = null;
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
  };
}

async function getSmtp() {
  const { _id, id, ...smtp } = await getCollection('smtp').findOne({ _id: 'config' }) || {};
  return smtp;
}

async function setSettings(settings) {
  await getCollection('settings').updateOne({ _id: 'site' }, { $set: settings }, { upsert: true });
}

async function setSmtp(smtp) {
  await getCollection('smtp').updateOne({ _id: 'config' }, { $set: smtp }, { upsert: true });
}

module.exports = {
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE,
  initializeDatabase,
  closeDatabase,
  pingDatabase,
  getCollection,
  getSettings,
  getSmtp,
  setSettings,
  setSmtp,
  hashPasswordSync,
};
