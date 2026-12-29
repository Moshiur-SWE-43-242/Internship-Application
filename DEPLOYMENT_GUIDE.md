# Deployment & Operations Guide

## 1. Required Production Environment Variables
Configure these values in your platform secret manager / `.env`:
- `NODE_ENV=production`
- `HOST=0.0.0.0`, `PORT=4173`, `TRUST_PROXY=true` (behind reverse proxy / HTTPS terminator)
- `MONGODB_URI` (Atlas or Replica Set URI for transaction support)
- `MONGODB_DB=m_square_devs`
- `SECRETS_ENCRYPTION_KEY` (32+ random bytes hex: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (bootstrap only; strong 10+ char password)
- `REDIS_URL` (recommended for multi-replica shared rate limiting + BullMQ email queue)
- `MALWARE_SCAN_MODE=required` with `CLAMAV_HOST` / `CLAMAV_PORT` when ClamAV is deployed
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`

## 2. Redis Cache
- Redis caches only the public config projection, public form schemas, and HR dashboard aggregate counts. Auth/session/OTP/MFA data and applicant records/responses are never cached.
- Cache reads/writes are best-effort: Redis errors or timeouts fall back to MongoDB, and the circuit breaker temporarily bypasses Redis after a failure.
- Optional tuning variables: `CACHE_COMMAND_TIMEOUT_MS` (250), `CACHE_COALESCE_WAIT_MS` (5000), `CACHE_TTL_PUBLIC_CONFIG_SEC` (300), `CACHE_TTL_PUBLIC_FORM_SEC` (300), `CACHE_TTL_HR_AGGREGATES_SEC` (30), and `CACHE_TTL_JITTER_PERCENT` (10). TTLs are capped at one day and jitter at 50 percent.
- Successful settings/role/form changes invalidate public config caches; application submissions, status changes, and deletions invalidate HR aggregates.
- Admins can inspect process-local aggregate cache counters at `GET /api/admin/cache/stats`. The endpoint is no-store and does not expose cache keys or values.

## 3. Docker Compose (App + MongoDB Replica Set + Redis)
```bash
docker compose up -d --build
```
Verify readiness: `curl http://127.0.0.1:4173/api/health`

## 4. Brand Image Upload Returns “API endpoint not found”
- The frontend and API must be served from the same Express origin. `npm start` serves both together; the default port is `4173` unless `PORT` is set. Open the URL printed in the startup log.
- A separate static preview server (for example, a page opened on port `8765`) does not provide `/api/admin/brand-assets/:slot`; its upload request will return 404. Use the Express URL or configure the preview server to proxy `/api` to Express.
- Confirm Express completed startup and `/api/health` is reachable. If MongoDB startup fails, the API server does not start. Resolve Atlas cluster/network access first; never disable TLS verification.
- After upgrading the app, restart `npm start` and hard-refresh the browser so it does not keep an older frontend bundle.

## 5. MongoDB Atlas Network Access Note
If startup logs `tlsv1 alert internal error` / `SSL alert number 80`:
1. Confirm your Atlas cluster is **Running** (not paused).
2. Add your deployment server's outbound IP to **Atlas → Network Access**.
3. Ensure outbound TCP `27017` is permitted. **Never** disable TLS validation.

## 6. Backup & Restore Verification
```bash
# Backup MongoDB
mongodump --uri="$MONGODB_URI" --db="$MONGODB_DB" --out="./backups/$(date +%F)"

# Backup private CV storage
tar -czf "./backups/uploads-$(date +%F).tar.gz" ./data/uploads

# Restore test into staging DB (ALWAYS test restore on staging first)
mongorestore --uri="$STAGING_MONGODB_URI" --nsFrom="$MONGODB_DB.*" --nsTo="${MONGODB_DB}_restore_test.*" "./backups/<date>/$MONGODB_DB"
```

## 7. Orphaned Upload Cleanup
```bash
node backend/jobs/cleanupOrphans.js --dry-run
node backend/jobs/cleanupOrphans.js
```

## 8. Monitoring & Operations
- **Readiness / Uptime:** Poll `GET /api/health` (returns HTTP `200` when MongoDB is connected, `503` otherwise).
- **Logs:** Structured JSON written to stdout/stderr with automatic redaction of passwords, tokens, and OTPs.
- **CI:** `.github/workflows/ci.yml` runs `npm audit --omit=dev`, `npm run check`, and `npm test` on every push/PR.
- **Graceful Shutdown:** Handles `SIGINT`/`SIGTERM` cleanly, draining HTTP requests, BullMQ worker, Redis, and MongoDB connections.
