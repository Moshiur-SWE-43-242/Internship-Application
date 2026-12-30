# Security Audit — M-Square Devs Internship Recruitment Portal

**Branch:** `security-and-production-hardening` (branched cleanly from `main` @ `dfcc1e7`)  
**Audit Date:** 2026-12-29

## Findings & Remediations

| # | Severity | Issue Found in Original Code | Affected File(s) | Fix Implemented | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | **Critical** | OTP plaintext code included in email subject (`"${code} is your..."`) and full HTML persisted in MongoDB `outbox` collection (`GET /api/admin/outbox/:id`) | `backend/lib/mailer.js`, `backend/modules/admin/admin.routes.js`, `backend/lib/db.js` | Removed OTP from subject line; never persist `html` for `otp_verification`, `password_reset`, or `mfa_code` emails; added idempotent startup migration scrubbing legacy OTP HTML from `outbox`. | Fixed & Tested |
| 2 | **Critical** | Plaintext SMTP password stored inside MongoDB `smtp` collection (`pass` field) | `backend/lib/db.js`, `backend/lib/crypto.js` | Implemented AES-256-GCM authenticated encryption (`encryptSecret`/`decryptSecret` with AAD) using `SECRETS_ENCRYPTION_KEY` env var. Legacy plaintext automatically migrates on startup/update. `SMTP_PASS` env overrides DB. Never returned via API. | Fixed & Tested |
| 3 | **Critical** | Any `role: 'hr'` account could view, edit, download CVs, and export CSV across ALL recruitment roles (no assignment scoping) | `backend/modules/hr/hr.routes.js`, `backend/modules/applications/applications.routes.js`, `backend/modules/admin/admin.routes.js` | Added `hrAssignments` collection & backend enforcement across list, detail, review PATCH, CV download, signed URLs, interview scheduling, applicant notifications, and CSV export. | Fixed & Tested |
| 4 | **High** | OTP TTL was 15 min; verification incremented attempts non-atomically (race condition allowing >5 guesses & replay) | `backend/lib/auth.js`, `backend/modules/auth/auth.routes.js` | Reduced TTL to 5 min; atomic `findOneAndUpdate` attempt increment *before* hash check; atomic single-use `usedAt` consumption; invalidate prior OTPs on reissue; 60s resend cooldown. | Fixed & Tested |
| 5 | **High** | Missing CSRF protection on cookie-authenticated mutations & missing Content-Security-Policy header | `backend/middleware/csrf.js`, `backend/middleware/security.js`, `frontend/app.js` | Added Double-Submit CSRF token (`msd_csrf` + `X-CSRF-Token`) + `Origin`/`Referer` verification; added `helmet` with strict CSP; frontend attaches `X-CSRF-Token` automatically. | Fixed & Tested |
| 6 | **High** | No password reset, no MFA for HR/Admin, weak 6-char password rule, no session rotation/logout-all, no account suspension, unverified applicants could query `/applications/mine` | `backend/lib/auth.js`, `backend/modules/auth/auth.routes.js`, `backend/lib/validators.js` | Migrated new hashes to **Argon2id** with transparent legacy `scrypt` rehash on login; strong 10+ char policy; verified-email password reset; TOTP MFA + hashed backup codes; session rotation & revocation; logout-all; suspension enforcement; `requireVerified` on applicant endpoints. | Fixed & Tested |
| 7 | **High** | CSV export wrapped cells in quotes without formula-injection neutralization (`=`, `+`, `-`, `@`) | `backend/lib/csv.js`, `backend/modules/hr/hr.routes.js` | Added formula prefix neutralization (`'`), HR-scoped export, and audit logging of every export. | Fixed & Tested |
| 8 | **High** | Deprecated `multer@1.4.5-lts.2` & missing malware-scanner abstraction / unsafe inline PDF headers | `package.json`, `backend/lib/malwareScanner.js`, `backend/lib/storage.js` | Upgraded to `multer@2.5.0`; added PDF magic bytes + active JS/Launch token heuristic + ClamAV (`clamd` `zINSTREAM`) integration (`off \| optional \| required`); served CVs as`attachment` with `nosniff` + `private, no-store` + short-lived HMAC signed URLs. | Fixed & Tested |
| 9 | **Medium** | Potential DOM-XSS via unvalidated `href` schemes (`javascript:`) in applicant URL fields | `frontend/app.js` | Added `safeUrl()` / `safeHrefAttr()` restricting links to `http:` / `https:` / `mailto:`; `rel="noopener noreferrer"` on external links; sandboxed email preview iframe with `referrerpolicy="no-referrer"`. | Fixed |
| 10 | **Medium** | Missing compound unique index `{ userId: 1, positionId: 1 }` allowed duplicate concurrent applications | `backend/lib/db.js`, `backend/modules/applications/applications.routes.js` | Added unique compound index + `E11000` -> HTTP 409 handling + Replica Set transaction helper (`runWithOptionalTransaction`). | Fixed & Tested |
| 11 | **Medium** | Missing MongoDB operator key / prototype pollution sanitization | `backend/middleware/sanitize.js`, `backend/lib/validators.js` | Rejects `$`-prefixed, dotted, `__proto__`, `constructor`, and `prototype` keys across `req.body` and `req.query`. | Fixed & Tested |

## Dependency Audit

- Executed `npm audit --omit=dev` → **0 vulnerabilities**.
- Upgraded `multer` from `1.4.5-lts.2` → `2.5.0`.
- Kept `express@4.22.3` (avoiding breaking `express@5` rewrite while `express-async-errors` remains compatible).

## Remaining Limitations (Honest Disclosure)

- **MongoDB Atlas Connectivity:** Local testing hit `tlsv1 alert internal error` (SSL alert 80) against Atlas from this machine's IP. Atlas Network Access IP whitelist / cluster status must be verified before deploying/running `npm start` against Atlas.
- **ClamAV Daemon:** Not installed on this Windows host; `MALWARE_SCAN_MODE=optional` falls back to PDF magic-byte + heuristic exploit check until `CLAMAV_HOST` is provided in production.
- **Redis / BullMQ:** Optional at runtime; without `REDIS_URL`, rate limiting uses in-process memory and email sends directly. Enable `REDIS_URL` before running multiple replicas.
- **Object Storage:** Local private disk (`data/uploads`) is used by default; migrate to private S3/R2 buckets when scaling across stateless replicas.
- **MFA Enforcement:** TOTP MFA setup/verify/disable and recovery codes are implemented for HR/Admin; mandatory enforcement toggle (`MFA_REQUIRED_FOR_PRIVILEGED`) should be enabled after onboarding admin authenticator apps.
