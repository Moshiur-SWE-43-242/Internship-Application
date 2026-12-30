# Database Improvements — MongoDB Native Driver

## Collections Added / Upgraded

| Collection | Purpose | Key Indexes |
| --- | --- | --- |
| `users` | Accounts with Argon2id hashes, suspension flags, encrypted TOTP MFA secrets, hashed backup codes, lockout counters | `email` (unique), `id` (unique), `role` |
| `roles` | Recruitment campaigns with lifecycle `status`, `openAt`, `closeAt`, `activeFormVersion` | `id` (unique), `{ status, sortOrder }` |
| `applications` | Applications with immutable `formVersion`, `formSnapshot`, `statusHistory`, `internalNotes`, `interviews`, `answersById` | `refId` (unique), `{ userId, positionId }` (unique compound!), `{ userId, submittedAt }`, `{ positionId, status, submittedAt }`, `{ status, submittedAt }` |
| `hrAssignments` | Recruitment-level HR authorization assignments | `{ userId, roleId }` (unique), `roleId` |
| `formVersions` | Immutable versioned Dynamic Form schemas (`v1`, `v2`, ...) | `{ roleId, version }` (unique), `id` (unique) |
| `sessions` | Server-side sessions with `userAgent`, hashed IP, `lastActiveAt`, `mfaVerified`, TTL expiry | `tokenHash` (unique), `userId`, `expiresOn` (TTL) |
| `otps` | 5-minute single-use OTPs scoped by `email:purpose` with atomic attempt counters & TTL | `{ email, purpose }` (unique), `expiresOn` (TTL) |
| `auditLogs` | Immutable trail of sensitive Auth/HR/Admin/Export events | `createdAt`, `{ actorId, createdAt }`, `{ targetType, targetId, createdAt }` |
| `outbox` | Bounded delivery audit metadata (sensitive OTP/reset/MFA HTML & codes stripped) | `sentAt` |
| `smtp` | Encrypted SMTP credentials (`passEncrypted` AES-256-GCM envelope) | `_id: 'config'` |

## Data Integrity & Safe Migrations

- **Zero destructive changes:** Legacy records in `users`, `applications`, `roles`, and `settings` are preserved intact.
- **Replica Set Transactions:** `runWithOptionalTransaction()` uses MongoDB multi-document transactions when connected to a Replica Set / Atlas, with graceful fallback on standalone MongoDB instances.
- **Idempotent Security Migrations (`runSecurityMigrations`):**
  1. Encrypts any legacy plaintext `smtp.pass` into `passEncrypted` (`$unset: { pass }`).
  2. Strips plaintext HTML & OTP codes from legacy `outbox` entries with `category` in `otp_verification`, `password_reset`, `mfa_code`.
- **Backup & Restore:** See `DEPLOYMENT_GUIDE.md` for `mongodump` / `mongorestore` and verification procedures.
