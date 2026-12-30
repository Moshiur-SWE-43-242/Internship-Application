# Implementation Report — M-Square Devs Portal Hardening

## Summary of Architectural & Feature Changes

All existing working features (branding, logo, official banner, Dual/Tri semester calculator, leadership messages, 5 internship positions, email OTP, application confirmation email, PDF CV upload, HR dashboard, Admin panel, CSV export) were preserved.

### Modular Backend Refactor

Replaced monolithic `backend/server.js` (981 lines) with modular CommonJS architecture:

- `backend/server.js` — Startup, queue worker initialization, graceful shutdown (`SIGINT`/`SIGTERM`).
- `backend/app.js` — Express app assembly, Helmet/CSP, body limits, sanitizer, health check, CSRF, routers, centralized error handler.
- `backend/config/env.js` — Strict production environment validation (`SECRETS_ENCRYPTION_KEY`, `MONGODB_URI`, `MONGODB_DB`).
- `backend/lib/` — `db.js`, `auth.js`, `crypto.js`, `logger.js` (structured JSON + OTP/secret redaction), `mailer.js`, `storage.js`, `malwareScanner.js`, `csv.js`, `validators.js`, `queue.js` (BullMQ + Redis), `rateLimiter.js` (Redis store fallback), `defaultFormSeeds.js`.
- `backend/middleware/` — `security.js`, `csrf.js`, `sanitize.js`, `errors.js`.
- `backend/modules/` — `auth/`, `forms/`, `applications/`, `hr/`, `admin/`, `audit/`.
- `backend/jobs/cleanupOrphans.js` — Safe orphaned PDF cleanup job (`--dry-run` supported).

### Major Functional Upgrades

- **Dynamic Form Builder (Immutable Versioning):** `formVersions` collection seeded with `v1` for all 5 positions. Super Admin can add/edit/reorder/delete questions across 11 field types (`short_text`, `long_text`, `email`, `phone`, `number`, `dropdown`, `radio`, `checkbox`, `date`, `url`, `file` + legacy `scale`), configure **conditional visibility (`showIf`)**, and publish immutable `v2`, `v3`, etc. Submitted applications persist `formVersionId`, `formVersion`, and `formSnapshot`.
- **Recruitment Campaign Management:** Added `status` (`draft`, `scheduled`, `published`, `closed`, `archived`), `openAt`, and `closeAt` deadlines computed server-side by `computeEffectiveRoleState()`.
- **HR Workflow Enhancements:** Server-side pagination, advanced filters (`role`, `status`, `academicSystem`, `minScore`, `maxScore`, `search`), **Private HR Internal Notes**, **Interview Scheduling** (with optional email notification), immutable **Status History**, applicant notification triggers, and HR-scoped formula-safe CSV export.
- **Admin Panel Enhancements:** Users & HR assignment checkboxes, account suspension/reactivation, self-deletion/self-demotion/last-admin protection, Dynamic Form Builder UI, Campaign/Deadline controls, active session viewer & revocation, paginated **Audit Log Viewer**, encrypted SMTP settings, redacted outbox, MFA (TOTP) setup/enable/disable, and Logout All Devices.
- **Frontend Security & UX (`frontend/app.js`):** Automatic `X-CSRF-Token` header, `safeUrl()`/`safeHrefAttr()` URL sanitization, 401 session expiration handling, Forgot/Reset Password flow, MFA challenge screen, modal focus restoration, dynamic conditional question rendering.
- **Operations & CI:** `Dockerfile` (non-root user + healthcheck), `docker-compose.yml` (App + MongoDB 7 Replica Set + Redis 7), `.github/workflows/ci.yml`, updated `.env.example`.

## Git Checkpoint

- Base commit: `dfcc1e7` (`main`)
- Active branch: `security-and-production-hardening` (no force-push to `main`).
