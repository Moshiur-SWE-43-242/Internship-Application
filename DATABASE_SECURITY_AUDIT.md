# Database Security and Access-Control Audit

**Project:** M-Square Devs Internship Recruitment Portal  
**Audit date:** 2026-12-29  
**Scope:** MongoDB collections and API access implemented in this repository. This is application-layer authorization; MongoDB does not provide row-level security in this project.

## Authorization model

Express attaches the session user in `backend/lib/auth.js`. Route middleware enforces authentication, email verification, privileged role, MFA, and HR role assignments. MongoDB queries scope applicant records by the authenticated session user ID and HR records by assigned `positionId`. The client-supplied user ID is not used to establish application ownership.

State-changing API requests are protected by the double-submit CSRF token and origin checks in `backend/middleware/csrf.js`. Request payloads are screened for MongoDB operator and prototype-pollution keys. These controls are defense in depth; the application does not configure MongoDB RLS.

## Collection access matrix

| Collection | Public read | Public write | Applicant | HR | Admin | Ownership and restrictions |
| --- | --- | --- | --- | --- | --- | --- |
| `users` | No raw documents. `/api/config` returns only the current authenticated user's sanitized profile; `/api/auth/me` requires authentication. | Registration creates a `user` account after validation. | Reads own sanitized profile; can change password and manage own sessions/MFA as allowed. | Reads own sanitized profile. | Reads redacted user records; can update role, verification, suspension, assignments, and delete an account. | Password hashes, MFA secrets, and backup hashes are excluded from admin user responses. Login and reset flows do not return user documents. |
| `roles` | `/api/config` exposes non-draft, non-archived role descriptions and effective status. | No public write. | Reads public role information. | `/api/hr/assignments` returns assigned roles; public role information remains available. | Reads and updates all roles and campaign status/deadline fields. | Draft and archived roles are withheld from non-admin configuration responses. |
| `applications` | No public read. | No anonymous write. | Verified account can create an application; ownership is taken from `req.user.id`. `/mine` queries only that ID. | Reads/updates only applications whose `positionId` is assigned; export uses the same scope. | Full application access; can delete applications. | Compound unique index on `{userId, positionId}` prevents duplicate applications. Private notes and stored file keys are excluded from applicant responses. |
| `hrAssignments` | No. | No. | No direct access. | Assignment IDs are attached to the authenticated HR session and used to scope queries. | Reads, replaces, and removes assignments. | Unique `{userId, roleId}` index. |
| `formVersions` | Active form for a public, non-draft/non-archived role only. | No public write. | Reads a role's active form; cannot publish. | No admin-form write access. | Reads all versions and publishes a new immutable version. | Applications retain a form snapshot/version. |
| `sessions` | No. | No anonymous session creation. | Creates sessions through authentication; can revoke own sessions. | Same, for own account. | Can list active sessions without token hashes and revoke a session. | Raw token exists only in the HttpOnly cookie; MongoDB stores a hash. Expired records use TTL cleanup. |
| `otps` | No. | No direct write; public auth flows may request an OTP. | Can request and verify codes for own authenticated email; password reset is OTP-gated. | Same account-bound flows. | No direct OTP read or write endpoint. | Stores a hash, expiry, attempt count, and use state. OTPs are single-use and attempt-limited. |
| `auditLogs` | No. | No direct write endpoint. Application services append records for tracked actions. | No. | No. | Paginated read access. | Audit writes are internal; sensitive values are redacted before logging. |
| `outbox` | No. | No direct write endpoint; mailer writes delivery records. | No. | No. | Reads redacted email metadata and authorized previews. | OTP/password-reset/MFA email HTML and subject are scrubbed; list responses omit HTML. |
| `smtp` | No credentials. `/api/config` exposes only whether SMTP is configured. | No. | No. | No. | Reads redacted metadata and updates SMTP configuration. | Password is encrypted at rest; `pass` is not returned by the API. |
| `settings` | `/api/config` returns an allowlist of public company, recruitment, and leadership settings. | No. | Reads public settings. | Reads public settings. | Reads full settings and updates allowlisted admin settings. | Internal email templates and MFA policy are not returned to unauthenticated users. |
| `metadata` | No. | No. | No. | No. | No direct API endpoint. | Used internally for idempotent legacy-data import bookkeeping. |

## Public endpoint audit

| Endpoint | Public behavior | Private-data boundary |
| --- | --- | --- |
| `GET /api/health` | Returns service/database readiness, queue mode, and uptime. | Does not return credentials, collection contents, or user information. |
| `GET /api/csrf-token` | Issues/returns the CSRF token cookie value. | Token is not an authentication credential; mutations still require origin and token checks. |
| `GET /api/config` | Returns an allowlisted settings view, public role metadata, SMTP configured boolean, and a sanitized current-user profile when signed in. | Does not return hashes, MFA secrets, SMTP credentials, applications, or internal email templates to public users. |
| `GET /api/forms/roles/:roleId` | Returns the active form for a visible role. | Draft and archived roles return 404 for non-admins. |
| `POST /api/auth/register` | Validates and creates an applicant account, then sends verification mail. | Response contains only sanitized user fields. Existing-account response currently indicates that the address is registered; see remaining risks. |
| `POST /api/auth/login` | Authenticates credentials and rotates the session. | Returns a sanitized profile and MFA/verification state only. |
| `POST /api/auth/forgot-password` | Accepts a reset request. | Uses a generic response to avoid confirming whether an email has an account. |
| `POST /api/auth/reset-password` | Changes a password after a valid, unexpired, single-use OTP. | Requires valid email, strong password, and OTP; revokes sessions afterward. |
| `GET /` and static files | Serves the public frontend, CSS, JS, and public image assets. | No environment or uploaded-CV directory is mounted as public static content. |

All other application, HR, and admin routes are gated by authentication, verification, role, assignment, or signed-download checks as described above. All state-changing `/api` routes pass through CSRF protection.

## Findings and remediation

| # | Severity | File | Lines | Finding | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | `backend/modules/auth/auth.routes.js`; `backend/lib/auth.js` | MFA setup/disable routes; privileged middleware | An authenticated privileged user could replace or disable MFA without proving the current factor. | Fixed: replacement and disable require a valid TOTP or atomically consumed backup code; disable is rejected while policy requires MFA. |
| 2 | MEDIUM | `backend/config/env.js`; `backend/lib/auth.js`; `backend/modules/auth/auth.routes.js` | MFA policy config/login/authorization | `MFA_REQUIRED_FOR_PRIVILEGED` and the stored policy were not enforced for privileged users without MFA. | Fixed: login routes users into enrollment, and HR/Admin endpoints reject privileged access until MFA is enrolled and verified. |
| 3 | LOW | `backend/modules/auth/auth.routes.js` | Registration existing-account response | Registration responses distinguish an existing email from a new address, permitting account/email enumeration. | Open: changing this requires an anti-enumeration registration flow that preserves verification UX. |

Focused regression tests cover privileged enrollment enforcement, MFA replacement/disable factor checks, protected settings, and unpublished-role visibility.

## Remaining risks and limitations

- The deployment's MongoDB account permissions, Atlas Network Access, backups, SMTP provider, Redis configuration, and reverse-proxy behavior were not independently inspected or tested.
- Registration currently reveals whether an email already has an account through its conflict response.
- Admin account deletion removes the user, sessions, and HR assignments but does not erase or anonymize that user's application records. The data-deletion workflow and retention policy must address those records before production use.
- Application data, CV files, and email logs have no confirmed retention schedule in the repository. No retention period is asserted here.
- This document reflects the checked-in application code and automated test evidence; it does not claim database-native row-level security.
