'use strict';

require('express-async-errors');

const express = require('express');
const path = require('path');

const { pingDatabase, getCollection, getSettings, getSmtp, computeEffectiveRoleState } = require('./lib/db');
const { attachUser, sanitizeUser } = require('./lib/auth');
const { isSmtpConfigured } = require('./lib/mailer');
const { isQueueEnabled } = require('./lib/queue');
const { securityHeadersMiddleware } = require('./middleware/security');
const { getOrIssueCsrfToken, csrfProtection } = require('./middleware/csrf');
const { sanitizeRequestMiddleware } = require('./middleware/sanitize');
const { notFoundApiHandler, errorHandler } = require('./middleware/errors');

const authRoutes = require('./modules/auth/auth.routes');
const formsRoutes = require('./modules/forms/forms.routes');
const applicationsRoutes = require('./modules/applications/applications.routes');
const hrRoutes = require('./modules/hr/hr.routes');
const adminRoutes = require('./modules/admin/admin.routes');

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
        queue: isQueueEnabled() ? 'bullmq' : 'direct',
        uptimeSec: Math.round(process.uptime()),
      });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'disconnected' });
    }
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
    const [settings, rawRoles, smtp] = await Promise.all([
      getSettings(),
      getCollection('roles').find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
      getSmtp(),
    ]);

    const roles = rawRoles
      .map((r) => {
        const { isOpen, effectiveStatus } = computeEffectiveRoleState(r);
        return { ...r, open: isOpen, effectiveStatus };
      })
      .filter((r) => req.user?.role === 'admin' || r.effectiveStatus !== 'archived');

    res.json({
      settings,
      roles,
      emailConfigured: isSmtpConfigured(smtp),
      csrfToken,
      user: sanitizeUser(req.user, req.assignedRoleIds),
      mfaVerified: Boolean(!req.user || !req.user.mfaEnabled || req.sessionDoc?.mfaVerified),
    });
  });

  // Enforce CSRF protection on all state-changing API routes
  app.use('/api', csrfProtection);

  // Modular API Routers
  app.use('/api/auth', authRoutes);
  app.use('/api/forms', formsRoutes);
  app.use('/api/applications', applicationsRoutes);
  app.use('/api/hr', hrRoutes);
  app.use('/api/admin', adminRoutes);

  // Unknown API route handler
  app.use('/api/*', notFoundApiHandler);

  // Static Frontend (assets, styles, JS)
  const PUBLIC_DIR = path.join(__dirname, '..', 'frontend');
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
