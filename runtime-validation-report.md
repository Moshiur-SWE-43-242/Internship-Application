# Runtime Validation Report

**Generated:** 2026-12-29T15:46:00+06:00  
**Target:** M-Square Devs Internship Application

## Summary

| Step | Status | Exit Code | Details |
|---|---|---:|---|
| Startup | PASS | 0 | `backend/server.js` started on `127.0.0.1:4189` against an isolated in-memory MongoDB replica set; `/api/health` returned 200. |
| Integration tests | PASS | 0 | `npm test`: 26 passed, 0 failed. Includes cache fallback/coalescing/invalidation, admin-managed brand images, auth/security flows, deletion requests, and policy-page delivery. |
| Syntax checks | PASS | 0 | `npm run check` completed successfully. |
| Production dependency audit | PASS | 0 | `npm audit --omit=dev`: 0 vulnerabilities. |
| Browser checks | PASS | 0 | Verified policy rendering and navigation, first-visit optional preferences off, reject flow, settings dialog close/focus return, and mobile layout without horizontal page overflow. |

**Overall:** PASS for the isolated code/runtime checks above. This is **not** a production deployment sign-off; external infrastructure and owner confirmations remain outstanding.

## Environment and validation scope

- Node.js: available, v22.19.0.
- Docker: unavailable; `docker info` could not connect to `npipe:////./pipe/dockerDesktopLinuxEngine`.
- Infrastructure tier: in-memory MongoDB replica set used for test and isolated startup checks. A real managed MongoDB deployment was not tested.
- Redis tier: cache behavior was unit-tested with an in-memory Redis-compatible fake, including Redis failure fallback and in-flight invalidation. A real Redis service and load benchmarks were not exercised.
- Browser tier: integrated browser/Playwright checks ran independently of Docker.
- The runtime smoke server used temporary in-memory data and blank SMTP settings; no real applicant or production database records were used.
- SMTP delivery, external provider connectivity, deployment TLS, backups, and multi-instance operation were not exercised.

## Policy pages

The Express server returned HTTP 200 and the expected page heading for:

- `frontend/privacy-policy.html`
- `frontend/terms-of-service.html`
- `frontend/cookie-policy.html`
- `frontend/refund-policy.html`

Each page includes policy navigation and links to the other policies. Cookie Settings from a policy page opens the preferences dialog in the portal.

## Remaining production gates

1. Resolve the `[REQUIRES OWNER CONFIRMATION]` items in the policies, including the legal entity/jurisdiction, privacy contact, provider/processing details, retention and deletion rules, and fee claims. Obtain appropriate legal review before publishing the policies as final.
2. Verify production MongoDB connectivity, access restrictions, backup/restore, and operational monitoring in the deployment environment. The configured remote database was intentionally not modified or used for this smoke test.
3. Configure and verify real SMTP delivery before enabling applicant registration or application submission.
4. Configure durable private CV storage and a shared rate-limit store before using multiple application replicas.
5. Verify the deployed Redis connection and run realistic cache/load benchmarks; unit tests do not establish production throughput.
6. Confirm the production reverse-proxy/HTTPS setup, trusted proxy settings, secrets, and privileged-account MFA enrollment.

No generated browser test files or Playwright dependency were added; browser validation was performed interactively, while the repository's existing Node test suite remains the automated test command.
