'use strict';

require('express-async-errors');

const express = require('express');
const path = require('path');

const { pingDatabase, getCollection, getSettings, getSmtp, computeEffectiveRoleState } = require('./lib/db');
const { attachUser, sanitizeUser, mfaRequiredForPrivileged } = require('./lib/auth');
const { isSmtpConfigured } = require('./lib/mailer');
const { isQueueEnabled, getRedisStatus } = require('./lib/queue');
const { CACHE_PREFIX, configuredTtl, remember } = require('./lib/cache');
const { BRAND_ASSET_SLOTS, getBrandAsset, getBrandAssetPath } = require('./lib/brandAssets');
const { securityHeadersMiddleware } = require('./middleware/security');
const { getOrIssueCsrfToken, csrfProtection } = require('./middleware/csrf');
const { sanitizeRequestMiddleware } = require('./middleware/sanitize');
const { notFoundApiHandler, errorHandler } = require('./middleware/errors');

const authRoutes = require('./modules/auth/auth.routes');
const formsRoutes = require('./modules/forms/forms.routes');
const applicationsRoutes = require('./modules/applications/applications.routes');
const hrRoutes = require('./modules/hr/hr.routes');
const adminRoutes = require('./modules/admin/admin.routes');
const privacyRoutes = require('./modules/privacy/privacy.routes');
const { adminRouter: aboutAdminRoutes, publicRouter: aboutPublicRoutes } = require('./modules/about/about.routes');
const PUBLIC_DIR = path.join(__dirname, '..', 'frontend');
const PUBLIC_SETTINGS_KEYS = [
  'companyName', 'tagline', 'recruitmentTitle', 'officialEmail', 'supportEmail',
  'location', 'recruitmentType', 'internshipType', 'internshipDuration',
  'weeklyCommitment', 'targetApplicants', 'applicationsOpen', 'announcementBanner',
  'unpaidNotice', 'aboutSummary', 'chairmanMessage', 'managingDirectorMessage',
  'aboutMission', 'aboutVision',
];

async function loadPublicConfigData() {
  const [settings, rawRoles] = await Promise.all([
    getSettings(),
    getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
  ]);
  const roles = rawRoles.filter((role) => {
    const status = role.status || (role.open ? 'published' : 'closed');
    return !['draft', 'archived'].includes(status);
  });
  const publicSettings = Object.fromEntries(
    PUBLIC_SETTINGS_KEYS.filter((key) => settings[key] !== undefined).map((key) => [key, settings[key]])
  );
  return { settings: publicSettings, roles };
}

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

  // Security headers + CSP
  app.use(securityHeadersMiddleware());

  // Strict body size limits (prevents DoS)
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '512kb' }));

  // Reject MongoDB operator keys & prototype pollution payloads
  app.use(sanitizeRequestMiddleware);

  // Health & Readiness check
  app.get('/api/health', async (_req, res) => {
    try {
      await pingDatabase();
      res.status(200).json({
        status: 'ok',
        database: 'connected',
        redis: getRedisStatus(),
        queue: isQueueEnabled() ? 'bullmq' : 'direct',
        uptimeSec: Math.round(process.uptime()),
      });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'disconnected' });
    }
  });

  app.get('/api/brand-assets/:slot', async (req, res, next) => {
    const slot = req.params.slot;
    if (!BRAND_ASSET_SLOTS.has(slot)) return res.status(404).json({ error: 'Brand asset not found.' });

    if (slot === 'chairman' || slot === 'viceChairman') {
      const leader = await getCollection('aboutContent').findOne({
        kind: 'leadership',
        slot,
        status: 'published',
      }, { projection: { _id: 1 } });
      if (!leader) return res.status(404).json({ error: 'Brand asset not found.' });
    }

    const settings = await getSettings();
    const uploadedName = settings.brandAssets?.[slot];
    const uploadedAsset = await getBrandAsset(uploadedName);
    const fallbackPath = {
      logo: path.join(PUBLIC_DIR, 'assets', 'logo.jpg'),
      banner: path.join(PUBLIC_DIR, 'assets', 'official-banner.jpg'),
    }[slot];

    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    });
    if (uploadedAsset) {
      res.type(uploadedAsset.mimeType).send(uploadedAsset.buffer);
      return;
    }
    if (uploadedName && getBrandAssetPath(uploadedName)) {
      return res.status(404).json({ error: 'Brand asset not found.' });
    }
    if (!fallbackPath) return res.status(404).json({ error: 'Brand asset not found.' });

    res.sendFile(fallbackPath, (err) => {
      if (!err) return;
      if (err.code === 'ENOENT' && !res.headersSent) return res.status(404).end();
      next(err);
    });
  });

  // Attach authenticated user & HR role assignments
  app.use(attachUser);

  // Public CSRF token issuance
  app.get('/api/csrf-token', (req, res) => {
    const csrfToken = getOrIssueCsrfToken(req, res);
    res.json({ csrfToken });
  });

  // Public configuration & active recruitment roles (issues CSRF cookie too)
  app.get('/api/config', async (req, res) => {
    const csrfToken = getOrIssueCsrfToken(req, res);
    const isAdmin = req.user?.role === 'admin';
    const isHr = req.user?.role === 'hr';
    const [configData, privilegedSettings, smtp] = await Promise.all([
      isAdmin
        ? (async () => {
          const [settings, rawRoles] = await Promise.all([
            getSettings(),
            getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
          ]);
          return { settings, roles: rawRoles };
        })()
        : remember(
          `${CACHE_PREFIX}public-config:v1`,
          configuredTtl('CACHE_TTL_PUBLIC_CONFIG_SEC', 300),
          loadPublicConfigData
        ),
      isHr ? getSettings() : Promise.resolve({}),
      getSmtp(),
    ]);
    const privilegedPolicy = isAdmin || isHr
      ? mfaRequiredForPrivileged(isAdmin ? configData.settings : privilegedSettings)
      : false;
    const roles = configData.roles
      .map((role) => {
        const { isOpen, effectiveStatus } = computeEffectiveRoleState(role);
        return { ...role, open: isOpen, effectiveStatus };
      })
      .filter((role) => isAdmin || !['draft', 'archived'].includes(role.effectiveStatus));

    res.json({
      settings: configData.settings,
      roles,
      emailConfigured: isSmtpConfigured(smtp),
      csrfToken,
      user: sanitizeUser(req.user, req.assignedRoleIds),
      mfaVerified: Boolean(!req.user || !req.user.mfaEnabled || req.sessionDoc?.mfaVerified),
      mfaRequiredForPrivileged: privilegedPolicy,
    });
  });

  // Enforce CSRF protection on all state-changing API routes
  app.use('/api', csrfProtection);

  // Modular API Routers
  app.use('/api/public/about', aboutPublicRoutes);
  app.use('/api/admin/about', aboutAdminRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/forms', formsRoutes);
  app.use('/api/applications', applicationsRoutes);
  app.use('/api/hr', hrRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/privacy', privacyRoutes);

  // Unknown API route handler
  app.use('/api/*', notFoundApiHandler);

  // Static Frontend (assets, styles, JS)
  app.use(express.static(PUBLIC_DIR, {
    etag: true,
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  }));

  // SPA fallback
  app.get('*', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Centralized error handler (never leaks internal stack traces)
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
