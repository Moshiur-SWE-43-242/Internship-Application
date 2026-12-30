# Automated Test Report

**Validation date:** 2026-12-30
**Runtime:** Node.js 22; isolated MongoDB replica set for the app integration suite
**Default command:** `npm test`

## Latest executed checks

| Check | Result | Evidence |
| --- | --- | --- |
| JavaScript project syntax | PASS | `npm run check` |
| Default unit/API/security/integration suite | PASS | `npm test`: 29 passed, 0 failed |
| Production dependency audit | PASS | `npm audit --omit=dev`: 0 vulnerabilities |
| Redis fake-client unit coverage | PASS | 8 cache tests are included in `npm test` |
| Real Redis 7 integration | NOT RUN | `npm run test:redis` skipped its one integration test because `REDIS_URL` was not set |
| Isolated app startup | PASS | Temporary MongoDB Memory Server replica set; `/api/health` returned 200 |
| Compose configuration | PASS | `docker compose config --quiet` exited 0; Compose warned that `SECRETS_ENCRYPTION_KEY` was unset in the current shell |
| Docker-backed runtime | BLOCKED | Docker CLI is present, but the Docker daemon is unavailable |
| Browser/Playwright flows | PARTIAL | Manual integrated-browser check of the leadership section at 1425 px and 375 px; no horizontal overflow, responsive columns, profile split, image ratio, and justified text verified. Registration/application/dashboard browser flows were not run |
| Production MongoDB/SMTP/ClamAV | NOT RUN | External services and credentials were not used |

The 29 default tests comprise 8 cache-helper unit tests, 8 foundational security/validation tests, and 13 API, authorization, privacy, and app integration tests. They use MongoDB Memory Server for the application integration setup, not the configured production database.

## Covered behavior

- Authentication, OTP, MFA, session revocation, and CSRF.
- Input validation, NoSQL-key rejection, CSV formula escaping, and PDF signature checks.
- Public config filtering, fixed-slot admin branding uploads, privacy deletion requests, HR scoping, and application duplicate prevention.
- Cache JSON serialization, fallback on Redis error, coalescing, TTL bounds, cross-cache invalidation, and in-flight stale-write races.
- Requested application placeholder delivery and the four legal pages.

## Real Redis integration

See `npm run test:redis` and the disposable Redis 7 setup in `DEPLOYMENT_GUIDE.md`. The suite covers Redis version, SET/GET, TTL expiry, cache scope separation, coalescing, cross-client invalidation, and client reconnect. It does not stop or restart a shared Redis daemon; outage fallback is unit-tested with a failing fake client and requires a separately controlled manual service test for real Redis.

## Not covered by this run

- Browser registration/login/OTP/application flows, visual regression across the whole site, keyboard interaction, and modal accessibility.
- Redis outage/restart under live application traffic, multiple independent Node processes, or production-like load.
- Atlas connectivity/TLS, real SMTP delivery, ClamAV scanning, backup restoration, deployment HTTPS, and production storage permissions.

Passing these checks is not a production deployment sign-off.
