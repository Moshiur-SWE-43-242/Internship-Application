# Deployment & Operations Guide

## 1. Required Production Environment Variables
Copy `.env.example` to your platform secret manager / `.env` and configure:
- `NODE_ENV=production`
- `HOST=0.0.0.0`, `PORT=4173`, `TRUST_PROXY=true` (behind reverse proxy / HTTPS terminator)
- `MONGODB_URI` (Atlas or Replica Set URI for transaction support)
- `MONGODB_DB=m_square_devs`
- `SECRETS_ENCRYPTION_KEY` (32+ random bytes hex: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (bootstrap only; strong 10+ char password)
- `REDIS_URL` (recommended for multi-replica shared rate limiting + BullMQ email queue)
- `MALWARE_SCAN_MODE=required` with `CLAMAV_HOST` / `CLAMAV_PORT` when ClamAV is deployed
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`

## 2. Docker Compose (App + MongoDB Replica Set + Redis)
```bash
docker compose up -d --build
```
Verify readiness: `curl http://127.0.0.1:4173/api/health`

## 3. MongoDB Atlas Network Access Note
If startup logs `tlsv1 alert internal error` / `SSL alert number 80`:
1. Confirm your Atlas cluster is **Running** (not paused).
2. Add your deployment server's outbound IP to **Atlas → Network Access**.
3. Ensure outbound TCP `27017` is permitted. **Never** disable TLS validation.

## 4. Backup & Restore Verification
```bash
# Backup MongoDB
mongodump --uri="$MONGODB_URI" --db="$MONGODB_DB" --out="./backups/$(date +%F)"

# Backup private CV storage
tar -czf "./backups/uploads-$(date +%F).tar.gz" ./data/uploads

# Restore test into staging DB (ALWAYS test restore on staging first)
mongorestore --uri="$STAGING_MONGODB_URI" --nsFrom="$MONGODB_DB.*" --nsTo="${MONGODB_DB}_restore_test.*" "./backups/<date>/$MONGODB_DB"
```

## 5. Orphaned Upload Cleanup
```bash
node backend/jobs/cleanupOrphans.js --dry-run
node backend/jobs/cleanupOrphans.js
```

## 6. Monitoring & Operations
- **Readiness / Uptime:** Poll `GET /api/health` (returns HTTP `200` when MongoDB is connected, `503` otherwise).
- **Logs:** Structured JSON written to stdout/stderr with automatic redaction of passwords, tokens, and OTPs.
- **CI:** `.github/workflows/ci.yml` runs `npm audit --omit=dev`, `npm run check`, and `npm test` on every push/PR.
- **Graceful Shutdown:** Handles `SIGINT`/`SIGTERM` cleanly, draining HTTP requests, BullMQ worker, Redis, and MongoDB connections.
