# M-Square Devs — Internship Recruitment 2026 Portal (Hardened v2.1)

Full-stack recruitment management system built with **Vanilla HTML/CSS/JS**, **Node.js**, **Express.js**, **MongoDB (native driver)**, **Argon2id**, **Helmet/CSP**, **CSRF protection**, **TOTP MFA**, **Multer v2**, **Nodemailer**, and optional **Redis / BullMQ**.

## Quick Start

```bash
npm install
npm run check
npm test
npm start
```

Open **<http://127.0.0.1:4173>**.

> **Note:** `npm start` requires `MONGODB_URI` and `MONGODB_DB` in `.env` pointing to a reachable MongoDB Atlas cluster or Replica Set.

## Documentation & Audit Reports

- [SECURITY_AUDIT.md](SECURITY_AUDIT.md) — Vulnerabilities found, fixes, dependency audit, and remaining limitations.
- [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) — Modular architecture & new feature summary.
- [DATABASE_IMPROVEMENTS.md](DATABASE_IMPROVEMENTS.md) — Collections, compound unique indexes, transactions & migrations.
- [TEST_REPORT.md](TEST_REPORT.md) — Automated security & integration test suite results (14/14 passing).
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) — Docker, Atlas, Redis, backups, monitoring, and CI instructions.

## Key Capabilities

- Branded M-Square Devs full-screen UI with official logo, banner, Dual/Tri semester calculator, and leadership notes.
- 5-minute single-use Email OTP verification (race-safe & redacted from outbox), strong Argon2id passwords, verified-email password reset, and TOTP MFA for HR/Admin.
- Dynamic Form Builder with 11 field types + scale, conditional visibility (`showIf`), and immutable form versioning.
- Recruitment campaign management (`draft`, `scheduled`, `published`, `closed`, `archived`, opening dates & deadlines).
- Recruitment-scoped HR Dashboard with pagination, filters, private internal notes, interview scheduling, status history, applicant notifications, and formula-safe CSV export.
- Super Admin Control Panel with HR assignments, account suspension, active sessions, audit logs, encrypted SMTP settings, and site configuration.
