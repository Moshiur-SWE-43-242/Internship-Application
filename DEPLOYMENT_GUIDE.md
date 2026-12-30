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
- Cache invalidation increments a Redis-shared category generation before scanning old keys. This makes invalidation visible across Node.js instances and prevents an in-flight older fetch from repopulating a key after a concurrent write.
- `GET /api/health` reports Redis connection status (`disabled`, `ready`, `connecting`, or the current ioredis state) as a diagnostic; Redis remains optional and does not make the MongoDB readiness check fail.
- Optional tuning variables: `CACHE_COMMAND_TIMEOUT_MS` (250), `CACHE_COALESCE_WAIT_MS` (5000), `CACHE_TTL_PUBLIC_CONFIG_SEC` (300), `CACHE_TTL_PUBLIC_FORM_SEC` (300), `CACHE_TTL_HR_AGGREGATES_SEC` (30), and `CACHE_TTL_JITTER_PERCENT` (10). TTLs are capped at one day and jitter at 50 percent.
- Successful settings/role/form changes invalidate public config caches; application submissions, status changes, and deletions invalidate HR aggregates.
- Admins can inspect process-local aggregate cache counters at `GET /api/admin/cache/stats`. The endpoint is no-store and does not expose cache keys or values.

### Real Redis 7 integration test

The default `npm test` suite uses a fake Redis client for deterministic unit coverage. The separate integration suite requires a disposable Redis 7 service:

```powershell
docker compose up -d redis
$env:REDIS_URL = "redis://127.0.0.1:6379"
npm run test:redis
Remove-Item Env:\REDIS_URL
```

The Compose Redis port is bound to loopback only. The integration suite verifies Redis 7, JSON SET/GET, TTL expiry, request coalescing, separate cache scopes, cross-client invalidation, and client reconnect. To manually exercise outage fallback, stop Redis while the app is running and confirm read endpoints still complete from MongoDB; restart with `docker compose start redis`. No automated test shuts down a shared Redis service. Never point the suite at production Redis.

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

## 5. Port Already in Use (`EADDRINUSE`)

- Only one process can listen on the configured host/port. Check whether the portal is already running before launching another copy:

  ```powershell
  Get-NetTCPConnection -LocalPort 4173 -State Listen
  Invoke-WebRequest http://127.0.0.1:4173/api/health
  ```

- If the health endpoint reports `"status":"ok"`, use that existing instance instead of starting another. The server now reports an occupied port clearly and exits without an unhandled Node.js error.
- To intentionally run a separate local instance, set a different `PORT` for that process. Do not terminate an unknown listener or silently change the production port.

## 6. MongoDB Atlas Network Access Note

If startup logs `tlsv1 alert internal error` / `SSL alert number 80`:

1. Confirm your Atlas cluster is **Running** (not paused).
2. Add your deployment server's outbound IP to **Atlas → Network Access**.
3. Ensure outbound TCP `27017` is permitted. **Never** disable TLS validation.

## 7. Backup & Restore Verification

```bash
# Backup MongoDB
mongodump --uri="$MONGODB_URI" --db="$MONGODB_DB" --out="./backups/$(date +%F)"

# Backup uploaded files (CVs, applicant photos, brand assets, and About CMS images)
tar -czf "./backups/uploads-$(date +%F).tar.gz" ./data/uploads

# Restore test into staging DB (ALWAYS test restore on staging first)
mongorestore --uri="$STAGING_MONGODB_URI" --nsFrom="$MONGODB_DB.*" --nsTo="${MONGODB_DB}_restore_test.*" "./backups/<date>/$MONGODB_DB"
```

Keep database backups, private uploads, and `SECRETS_ENCRYPTION_KEY` in separately controlled, encrypted storage. Define backup retention with the data owner and applicable legal obligations; this repository does not establish a retention period. Verify indexes after restore with `mongosh "$MONGODB_URI/$MONGODB_DB" --eval "db.getCollectionNames().forEach(n => print(n + ': ' + JSON.stringify(db.getCollection(n).getIndexes().map(i => i.name))))"`. Sessions and OTP documents have MongoDB TTL indexes on `expiresOn`; TTL deletion is asynchronous and must not be used as an exact-time authorization check.

### Encryption key safety and rotation

- Development may derive a machine/workspace-specific fallback key and logs a warning. Production startup requires `SECRETS_ENCRYPTION_KEY`.
- Preserve the exact production key in a secret manager and encrypted recovery backup. Replacing it without re-encrypting stored SMTP/MFA secret envelopes makes those values undecryptable; there is no key-ID/keyring rotation tooling in this release.
- Until a reviewed rotation utility exists, do not rotate a key in place. Plan a maintenance window, back up MongoDB and the old key, inventory all encrypted envelopes, and perform a tested old-key decrypt/new-key encrypt migration in staging before production. Keep the old key available until restored backups and all migrated envelopes are verified. If that migration cannot be performed safely, retain the key and treat loss as a recovery incident rather than silently changing it.

## 8. Orphaned Upload Cleanup

```bash
node backend/jobs/cleanupOrphans.js --dry-run
node backend/jobs/cleanupOrphans.js
```

The cleanup job also scans the branding directory for image files older than one hour that are not referenced by site settings or any About CMS record. Review the dry-run logs before deleting files, and run cleanup only where it can see the same shared upload/branding storage as all application instances.

## 9. About Section CMS

- Manage leadership, the four department slots and members, reviews, and interview-board entries in **Admin Panel → About Section**.
- CMS records are private until explicitly published. Public About responses include only published content; leadership publication requires a valid configured portrait.
- About images use validated brand-image storage. Keep the branding directory durable and backed up with the database; orphaned image cleanup is included in `cleanupOrphans.js`.
- The public About API is `GET /api/public/about`; admin APIs are under `/api/admin/about` and require administrator authentication plus CSRF protection for writes.

## 10. Applicant Uploads
- Application submissions require a PDF CV (max `MAX_PDF_BYTES`, default 10 MB) and one recent JPEG/PNG formal photo (max 5 MB).
- CVs are scanned before storage optimization. The server applies built-in lossless gzip only when it produces a smaller file; downloads are transparently decompressed back to the original PDF. PDFs that are already compressed remain unchanged.
- CVs and applicant photos are stored on private local/shared filesystem storage, not in MongoDB. Back up `data/uploads` with MongoDB and apply the existing private-storage access controls.

## 11. Monitoring & Operations

- **Readiness / Uptime:** Poll `GET /api/health` (returns HTTP `200` when MongoDB is connected, `503` otherwise).
- **Logs:** Structured JSON written to stdout/stderr with automatic redaction of passwords, tokens, and OTPs.
- **CI:** `.github/workflows/ci.yml` runs `npm audit --omit=dev`, `npm run check`, and `npm test` on every push/PR.
- **Graceful Shutdown:** Handles `SIGINT`/`SIGTERM` cleanly, draining HTTP requests, BullMQ worker, Redis, and MongoDB connections.

## 12. Multi-instance limitations

- MongoDB-backed sessions and Redis rate limits/cache invalidation can be shared across instances when configured against the same services.
- `data/uploads` is local filesystem storage. Every replica must use the same private durable shared filesystem path (configured through `UPLOAD_DIR`) or the app must be migrated to a private object-storage adapter before scaling horizontally. The repository does not automatically migrate existing files; back them up and plan an explicit migration.
- Run orphan cleanup only where it can see the same shared upload directory as all app instances. Avoid running cleanup concurrently with active uploads.
- BullMQ uses a shared Redis queue; verify only one intended worker process pool is deployed for the queue. Queue job retention is currently count-based, not a complete archival strategy.
