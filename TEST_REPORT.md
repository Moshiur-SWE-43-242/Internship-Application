# Automated Test Report

**Command Executed:** `node --test --test-force-exit backend/tests/security-and-integration.test.js`  
**Database Engine:** Isolated `MongoMemoryReplSet` (real MongoDB 8.3 single-node replica set)  
**Environment:** Windows 11, Node.js `v22.19.0`, `NODE_ENV=test`  
**Final Result:** **14 / 14 PASSED (0 failed, 0 skipped, ~10.77s)**

## Executed Test Matrix
| # | Test Case | Result | Duration |
|---|---|---|---|
| 1 | Unit: AES-256-GCM encrypt/decrypt secret & tamper detection | PASS | 2706 ms |
| 2 | Unit: Argon2id password hashing + legacy scrypt migration compatibility | PASS | 764 ms |
| 3 | Unit: Strong password validation rejects weak inputs | PASS | 0.8 ms |
| 4 | Unit: CSV formula injection neutralization | PASS | 0.6 ms |
| 5 | Unit: OTP email subject never leaks plaintext 6-digit code | PASS | 0.8 ms |
| 6 | Unit: NoSQL operator & prototype pollution detection | PASS | 0.4 ms |
| 7 | Unit: Conditional dynamic form validation | PASS | 1.0 ms |
| 8 | Unit: PDF magic-byte and dangerous token checks | PASS | 12.3 ms |
| 9 | Security: OTP 5-minute expiry, race-safe attempt limit & replay prevention | PASS | 105.5 ms |
| 10 | API: Health check, security headers & CSP present | PASS | 44.0 ms |
| 11 | API: CSRF blocks cookie-authenticated POST without valid token | PASS | 130.3 ms |
| 12 | Integration: Admin login (legacy scrypt → Argon2id), encrypted SMTP, HR scoping, duplicate prevention, CSV export & audit trail | PASS | 2732.7 ms |
| 13 | Security: MFA setup/verify flow & logout-all session revocation | PASS | 327.2 ms |
| 14 | Security: Outbox never persists plaintext OTP HTML for sensitive categories | PASS | 78.2 ms |

## Syntax Checks
- `node --check backend/server.js` — PASS
- `node --check backend/app.js` — PASS
- `node --check frontend/app.js` — PASS

## Gaps Not Yet Automated
- End-to-end Playwright browser tests (UI interactions & visual regression) were not added yet because Playwright browsers are not installed in this environment.
- Live SMTP inbox delivery test requires an active Gmail App Password.
- Live ClamAV `clamd` integration test requires a running ClamAV daemon.
