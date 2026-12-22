# Skillora — Complete Live Infrastructure Audit Report

- **Repository:** `https://github.com/mugesh05/Skillora`
- **Audited Commit:** `ffc7cb5` (`main`) — `Remove unused files, stale docs, and broken duplicate service`
- **Audit Date:** 2026-12-19 (UTC+05:30)
- **Local Environment:** Windows, Node.js `v22.22.2`
- **Overall Readiness Decision:** **NOT READY FOR PRODUCTION** *(live infrastructure is NOT VERIFIED / BLOCKED; multiple production configuration and security gaps identified)*

> **Safety notice:** This audit was performed strictly read-only against application code and remote endpoints. No production deployments, restarts, environment-variable changes, database mutations, customer emails, escrow activations, commits, or pushes were executed. No secret values are included anywhere in this report.

---

## Executive Summary

Application-level controls (fail-closed production config validation, disabled escrow, SQLite integrity checks, migration ledger, transactional migrations, backup/restore logic, R2 upload validation/authorization, secret scan of tracked files, zero high vulnerabilities in `npm audit`, 78/78 isolated API/socket E2E checks, and GitHub Actions CI run #12 on `ffc7cb5`) **pass locally and in CI**.

However, **none of the live production infrastructure could be verified**:
1. **Render:** No Render API key/CLI/dashboard access is available, and the only URL referenced in the repo (`https://skillrora.onrender.com`) returned **HTTP 404** on both `/` and `/api/health`.
2. **Cloudflare R2:** No R2 credentials or API token exist in this environment (`R2_*` and `CLOUDFLARE_API_TOKEN` are all unset). Live bucket accessibility, upload/download/delete, and bucket policies are **BLOCKED**.
3. **SMTP Email:** No SMTP credentials or authorized test recipient are available (`SMTP_*` and `EMAIL_FROM` are all unset). Live TLS/auth/email delivery is **BLOCKED**.
4. **Live Backup & Restore:** Local/mocked round-trip passed with SHA-256 and `PRAGMA integrity_check` verification, but real R2 backup storage and restore are **BLOCKED**.
5. **High-impact code/config issues found during audit:**
   - **Root `render.yaml` vs `skillrora/render.yaml` mismatch:** Render reads the root `render.yaml` by default, which is missing all 7 `R2_*` variables and `ADMIN_BOOTSTRAP_TOKEN` required by `validateProductionConfig()`.
   - **Git history contains a committed database backup:** `skillrora/server/skillrora.db.bak` was added in commit `3d0ce72` and only deleted later in `f9ad0f0` — it remains retrievable in the **public** repository's Git history.
   - **Express 4 unhandled async errors in `server/routes/files.js`:** `GET /api/files/public/:id` (lines 250–261) and `GET /api/files/:id/download-url` (lines 263–300) lack `try/catch`, so R2 failures can cause unhandled promise rejections.
   - **Socket.IO skips `revoked_tokens` and uses `process.env.JWT_SECRET` directly** (`server/socketHandler.js:18-34`): revoked tokens can still open Socket.IO connections until expiry, and dev sessions break without explicit `JWT_SECRET`.
   - **Security headers & rate limiting gaps:** CSP is disabled (`helmet({ contentSecurityPolicy: false })` in `server/index.js:49-54`), global error handler returns `err.message` (`server/index.js:105-108`), and `apiLimiter` / `passwordResetLimiter` in `server/middleware/rateLimiter.js` are never mounted.

---

## Phase 1 — Project Inspection

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Stack identification | Repository inspection | Backend: Express `^4.21.2` + Socket.IO `^4.7.5` (ESM, Node `>=22.13.0`); Frontend: React `^18.3.1` + Vite `^8.4.2`; DB: built-in `node:sqlite` (`DatabaseSync`); Storage: Cloudflare R2 (`@aws-sdk/client-s3` + presigner); Email: `nodemailer ^10.6.5`; Deploy: Render | `skillrora/package.json`, `render.yaml`, `skillrora/render.yaml` | **VERIFIED** | `node:sqlite` is still marked experimental in Node `v22.22.2` (`ExperimentalWarning`) | Plan upgrade path or pin/test Node 22 LTS SQLite stability; evaluate managed DB (Postgres) if scaling beyond single instance |
| Render config files | Inspected `render.yaml` and `skillrora/render.yaml` | Two divergent Blueprint files exist. Root `render.yaml` omits `ADMIN_BOOTSTRAP_TOKEN`, `SMTP_PORT: 587` default, and all 7 `R2_*` env vars | `render.yaml:1-44`, `skillrora/render.yaml:1-60` | **FAILED** | Deploying from root `render.yaml` will fail `validateProductionConfig()` at boot | Consolidate into root `render.yaml` (preserving all `R2_*`, `ADMIN_BOOTSTRAP_TOKEN`, and `SMTP_PORT: 587`) and remove the duplicate |
| Required prod env vars | Inspected `server/config.js` | `validateProductionConfig()` requires `APP_URL`, `CORS_ORIGIN`, `SQLITE_PATH`, `UPLOADS_PATH`, `JWT_SECRET` (>=32 chars), `ADMIN_PASSWORD` (>=12 chars), `SMTP_HOST`, `SMTP_PORT` (1–65535), `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL`, `R2_BACKUP_BUCKET_NAME` (must differ from `R2_BUCKET_NAME`), `R2_ENDPOINT` or `R2_ACCOUNT_ID`, and `ESCROW_MODE=disabled` | `skillrora/server/config.js:1-60`, called at `skillrora/server/db.js:9` | **VERIFIED** | None in validator itself; live values cannot be inspected without Render access | Verify all variables exist in Render Dashboard secret manager |
| Health-check endpoint | Inspected `server/index.js:83-90` | `GET /api/health` returns `{ status, service, escrowMode, persistentStorageConfigured }` | `skillrora/server/index.js:83-90` | **VERIFIED** | Health check does **not** run a lightweight DB query (`SELECT 1`) or report disk/R2/SMTP readiness | Keep `/api/health` fast for liveness, and add a lightweight DB check (e.g. `SELECT 1`) without exposing secrets |
| GitHub Actions CI | Public GitHub API | Latest run `#12` on `main` (`ffc7cb56`) **passed** (`completed/success`). Prior runs `#8`–`#11` also passed | `https://github.com/mugesh05/Skillora/actions/runs/50503467935` (2026-12-19T15:13:25Z) | **VERIFIED** | CI uses ephemeral temp DB and mocked R2; it does not verify live Render/R2/SMTP | Add post-deploy smoke checks once live services are provisioned |
| Application code untouched | `git status` check | No application files modified during audit (only this report file created) | Audit safety compliance | **VERIFIED** | None | Keep report uncommitted until user approves |

---

## Phase 2 — Render Live Infrastructure

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Render CLI / API access | Shell env & CLI check | `RENDER_API_KEY` UNSET, `RENDER_SERVICE_ID` UNSET, `render` CLI not installed | Env presence audit (names only) | **BLOCKED** | Cannot query Render services, deploys, logs, env vars, or persistent disk | Provide read-only Render API access or inspect Render Dashboard manually |
| Production service availability | Read-only HTTP GET to `https://skillrora.onrender.com/api/health` and `/` | Both returned **HTTP 404 Not Found** | `Invoke-WebRequest` against `https://skillrora.onrender.com` (referenced in `skillrora/r2-cors.json:4`) | **FAILED** | No live Skillora service is reachable at the configured Render URL (either undeployed, suspended/deleted, or on a different hostname) | Confirm exact live Render URL/service ID, deploy from unified `render.yaml`, and update `r2-cors.json` + `APP_URL`/`CORS_ORIGIN` |
| Latest deployed Git commit | Render dashboard/API | Not accessible | No Render API/dashboard access | **NOT TESTED** | Cannot confirm deployed commit matches `ffc7cb5` | Check Render Deploys tab or API |
| Deployment status, build/startup logs, runtime errors | Render dashboard/API | Not accessible | No Render API/dashboard access | **NOT TESTED** | Cannot inspect live build/runtime logs | Review Render Logs after granting access or deploying |
| Production env var presence | Render dashboard/API | Not accessible | No Render API/dashboard access | **NOT TESTED** | Cannot confirm required secrets exist on Render | Confirm every key in `server/config.js` is configured (names only) |
| Persistent disk config vs DB path | Config inspection + live check | Config declares 1 GB disk `skillrora-data` at `/var/data` with `SQLITE_PATH=/var/data/skillrora.db` and `UPLOADS_PATH=/var/data/uploads`. Live mount **not verified** | `render.yaml:10-13,27-30`, `skillrora/render.yaml:10-13,27-30` | **NOT TESTED** | Cannot prove `/var/data` is actually attached and writable on Render | After deploy, verify disk mount in Render Shell (`df -h /var/data`, `ls -la /var/data`) |
| Restart & redeployment persistence | Render restart test | Not permitted/not accessible | Rule 2 & no Render access | **NOT TESTED** | Live durability across restarts/deploys is unproven | Perform controlled staging restart test before launch |

---

## Phase 3 — Database Persistence

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Isolated DB connection & pragmas | Disposable temp SQLite script | Connected cleanly; `journal_mode = wal`, `foreign_keys = 1`, `PRAGMA integrity_check = ok` | Temp DB created in `%TEMP%`, size `221184` bytes, 30 tables | **VERIFIED** | `node:sqlite` emits `ExperimentalWarning` in Node `v22.22.2` | Track Node 22 SQLite stability; keep automated backups active |
| Write/read persistence across close & reopen | Disposable temp SQLite script | Inserted `audit_persistence_probe = 'ok-2026-12-19'`, closed connection, reopened with fresh `DatabaseSync`, read back `'ok-2026-12-19'`, `integrity_check = ok` | Isolated script exit code `0` (temp dir deleted afterward) | **VERIFIED** | Tests local disk persistence only — not Render persistent disk | Repeat on Render staging disk across a controlled restart |
| Migration execution & schema | Disposable temp SQLite script | All **9** SQL migrations recorded in `schema_migrations` atomically (`BEGIN IMMEDIATE`), creating 30 tables | `20231130_add_escrow_verification.sql` through `20231208_support_ticket_fields.sql` | **VERIFIED** | Migration compatibility against a **copy of an older real production DB** was not tested | Test upgrades against an anonymized backup of any existing DB |
| Live database file location & disk mount | Render inspection | Not accessible | No Render access; local dev reports `persistentStorageConfigured: false` on `http://localhost:5000/api/health` | **NOT TESTED** | Live DB location on Render cannot be confirmed | Verify `SQLITE_PATH` points inside `/var/data` in Render |
| Legacy local upload migration | Code & docs inspection | `/uploads` static serving is restricted to `NODE_ENV === 'development'` (`server/index.js:57-59`) | `skillrora/server/index.js:57-59`, `docs/PRODUCTION_READINESS_REPORT.md:18` | **BLOCKED** | If any prior installation has files in local `uploads/`, no automatic migration to R2 exists | Confirm whether legacy local uploads exist; migrate & verify in R2 before production cutover |

---

## Phase 4 — Cloudflare R2 Storage

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| R2 credentials & API access | Env presence check | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`, `R2_PUBLIC_BASE_URL`, `R2_BACKUP_BUCKET_NAME`, `CLOUDFLARE_API_TOKEN` are all **UNSET** | Env presence audit (names only) | **BLOCKED** | No credentials available to verify live R2 | Provide staging/least-privilege R2 credentials via secure secret injection |
| Unconfigured R2 behavior | Isolated runtime check | `isR2Configured()` returned `false`; `getR2Client()` threw `Cloudflare R2 credentials are not configured.` | Isolated Node test script | **VERIFIED** | None — fails cleanly on upload presign (`503` in `files.js:100-102`) | None for presign route |
| Mocked R2 upload/validation/quota/delete | `npm run test:security` | **4/4** test groups passed (magic bytes, size limits, RBAC, quota tracking, chat privacy, R2 delete failure preservation) | `npm --prefix D:\Skillora\skillrora run test:security` (exit `0`) | **VERIFIED** | Mocked client only; does not validate live bucket CORS/IAM/presigned URLs | Run live staging R2 upload/download/delete test |
| Live bucket access, upload, download, delete | Not executable | Cannot execute without R2 credentials | All `R2_*` unset | **BLOCKED** | Live R2 behavior unverified | Test with a dedicated staging object in an authorized bucket, then delete it |
| Error handling when R2 fails on download routes | Code inspection | `GET /api/files/public/:id` (`files.js:250-261`) and `GET /api/files/:id/download-url` (`files.js:263-300`) are `async` handlers **without `try/catch`** on Express `4.21.2` | `skillrora/server/routes/files.js:250-300` | **FAILED** | Express 4 does not catch rejected promises from async handlers — an R2 error during presigned download generation can trigger an unhandled rejection | Wrap both handlers in `try/catch` (returning `502`/`503` safely without leaking internal error details) |
| CORS policy review | Inspected `skillrora/r2-cors.json` | Allows `https://skillrora.onrender.com` and `http://localhost:5173` with `GET`, `PUT`, `HEAD` | `skillrora/r2-cors.json:1-23` | **NOT TESTED** | Live bucket CORS policy not verified; contains `localhost:5173` (should be removed for prod-only buckets) | Apply and verify CORS on the live R2 bucket using exact production origin(s) only |

---

## Phase 5 — SMTP Email Infrastructure

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| SMTP credentials availability | Env presence check | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` are all **UNSET** | Env presence audit (names only) | **BLOCKED** | Cannot test live SMTP handshake, TLS, or auth | Provide staging SMTP creds and an explicit test recipient address |
| Unconfigured SMTP behavior | Isolated runtime check | `isEmailConfigured()` returned `false`; logged safe warning `[email] SMTP is not configured; email notifications are disabled.`; `sendEmail()` returned `{ configured: false, sent: false }` without throwing | Isolated Node test script | **VERIFIED** | None — degrades cleanly in dev/test | Keep `validateProductionConfig()` enforcing SMTP vars in prod |
| TLS configuration review | Code inspection | `nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })` (`server/services/email.js:10`) | `skillrora/server/services/email.js:1-37` | **VERIFIED** | Port `587` relies on opportunistic STARTTLS rather than explicitly setting `requireTLS: true` | Add `requireTLS: port === 587` (or explicit TLS flag) so credentials cannot be sent in cleartext on downgrade |
| Retry & logging behavior | Code inspection | Retries up to 3 times with backoff (`attempt * 250` ms) and logs only error code (no recipient/body/credentials) | `skillrora/server/services/email.js:22-33` | **VERIFIED** | None | None |
| Live SMTP connection & email delivery | Not executable | No SMTP credentials and no authorized test recipient | Rule 9 & missing creds | **BLOCKED** | Real verification/reset/support email delivery and SPF/DKIM/DMARC are unverified | Test delivery to an authorized inbox and verify spam placement/DNS records |

---

## Phase 6 — Backup and Restore

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Backup unit tests | `npm run test:backup` | **2/2** passed (integrity check, pruning expired objects, restore without overwrite, checksum mismatch rejection) | `npm --prefix D:\Skillora\skillrora run test:backup` (exit `0`) | **VERIFIED** | Mocked S3/R2 client only | Validate against live `R2_BACKUP_BUCKET_NAME` |
| Isolated backup & restore round-trip | Disposable temp DB + in-memory S3 adapter | Created `VACUUM INTO` snapshot (`8192` bytes, `skillrora/sqlite/...`), restored to new DB path, verified all rows (`alpha`, `beta`) matched and `PRAGMA integrity_check = ok`, verified overwrite refusal error | Isolated Node test script | **VERIFIED** | Uses `setInterval(..., 24h)` in-process (`server/index.js:115-126`) + startup backup (`server/index.js:33-44`); `RETENTION_DAYS = 7` is hardcoded (`databaseBackup.js:17`) | Consider external cron/monitoring/alerting for missed backups and configurable retention |
| Live R2 backup creation, storage & restore | Not executable | `R2_BACKUP_BUCKET_NAME` and R2 credentials are unset | Env presence audit | **BLOCKED** | Real off-site backup upload/download/restore is unverified | Run `createDatabaseBackup` and `npm run db:restore` against a live staging backup bucket and verify uploaded files recovery strategy |
| Uploaded-files backup | Code/docs inspection | SQLite backup only covers the database; R2 application objects (`R2_BUCKET_NAME`) have no automated replication/versioning visible in repo | `server/services/databaseBackup.js` | **NOT TESTED** | Losing/deleting R2 objects is not covered by SQLite backups | Enable R2 bucket versioning/lifecycle rules and document object recovery |

---

## Phase 7 — Security and Configuration

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Tracked-file secret scan | `npm run test:secrets` | **PASS** — 110 tracked files scanned, no secrets detected | `npm --prefix D:\Skillora\skillrora run test:secrets` (exit `0`) | **VERIFIED** | Pattern-based scanner does not scan Git history | Pair with history scanner (e.g. `gitleaks` / `trufflehog`) |
| Git history sensitive files | `git log --all --name-status` (names only, no content printed) | **`skillrora/server/skillrora.db.bak`** was added in `3d0ce72` and removed in `f9ad0f0` — still exists in public Git history | `git log --all --oneline --name-status -- '.env' 'skillrora/.env' '*.db' '*.bak' '*.pem' '*.key'` | **FAILED** | Public Git history retains an old SQLite database backup (potential exposure of old hashes, emails, or seed data) | Audit contents privately, rotate any credentials/secrets ever present in it, and purge from Git history with owner approval (`git filter-repo`) |
| Dependency vulnerabilities | `npm audit --audit-level=high` | **0 vulnerabilities** | `npm --prefix D:\Skillora\skillrora audit --audit-level=high` (exit `0`) | **VERIFIED** | None | Re-run regularly in CI |
| Production fail-closed startup | Isolated Node call to `validateProductionConfig()` | With `NODE_ENV=production` and unset vars, threw `Missing required production configuration: APP_URL, CORS_ORIGIN, ...` | Isolated Node test script | **VERIFIED** | None | Keep enforced |
| CORS fallback in code | Code inspection | `server/index.js:62` and `server/socketHandler.js:9` fall back to `'http://localhost:5173'` if `CORS_ORIGIN` is unset | `skillrora/server/index.js:60-65`, `skillrora/server/socketHandler.js:9-16` | **VERIFIED** | Mitigated in production by `validateProductionConfig()`, though `server/index.js:62` only accepts a single origin string (unlike `socketHandler.js` which splits on `,`) | Keep `CORS_ORIGIN` strictly single HTTPS origin in prod (already validated by `config.js:50`) |
| Content Security Policy (CSP) | Runtime header check on `http://localhost:5000/api/health` + code inspection | `Content-Security-Policy` header is **empty**; `helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false })` | `skillrora/server/index.js:49-54`, live header probe | **FAILED** | CSP is completely disabled despite prior commit message mentioning CSP | Re-enable a tested CSP tailored to the app's origins (self, Google Fonts, R2 public/presigned URLs, WebSocket) |
| Security headers (other) | Runtime header check on `http://localhost:5000/api/health` | `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` present | Live header probe | **VERIFIED** | HSTS not observed locally (HTTP); must verify HTTPS + HSTS on Render | Confirm `Strict-Transport-Security` on live HTTPS endpoint |
| Error messages exposing internals | Code inspection | Global error handler sends `err.message \|\| 'Internal server error.'` (`server/index.js:105-108`); `files.js:246` sends `err.message` on R2 verification error | `skillrora/server/index.js:105-108`, `skillrora/server/routes/files.js:246` | **FAILED** | Internal error strings (SQLite/AWS SDK messages) can leak to clients in production | Return generic error messages for 5xx/upstream errors in `NODE_ENV=production` while logging details server-side |
| Auth & session revocation (HTTP vs Socket.IO) | Code inspection | HTTP middleware checks `revoked_tokens` (`middleware/auth.js:50,68,84`). **Socket.IO does NOT check `revoked_tokens`** and reads `process.env.JWT_SECRET` directly instead of sharing the module secret (`socketHandler.js:26`) | `skillrora/server/socketHandler.js:18-34`, `git grep revoked_tokens` | **FAILED** | Logged-out/revoked JWTs remain valid for Socket.IO until 7-day expiry; dev Socket.IO fails without explicit `JWT_SECRET` | Reuse `verifyToken()` from `middleware/auth.js` inside `socketHandler.js` |
| Admin bootstrap token comparison | Code inspection | `auth.js:16` compares `suppliedToken !== configuredToken` with standard inequality | `skillrora/server/routes/auth.js:16` | **VERIFIED** | Minor timing side-channel (mitigated by `authLimiter` and optional token) | Use `crypto.timingSafeEqual` on equal-length buffers |
| Rate limiting coverage | Code inspection & grep | `authLimiter` (mounted on `/api/auth`), `uploadLimiter` (mounted on upload endpoints), and ticket `createLimiter` are active; `apiLimiter` and `passwordResetLimiter` are defined but **never mounted**; `server/index.js:5` has unused `rateLimit` import | `skillrora/server/middleware/rateLimiter.js:1-33`, `skillrora/server/index.js:5-6,68` | **FAILED** | General `/api` routes and password reset lack dedicated mounted limiters | Mount `apiLimiter` on `/api` and `passwordResetLimiter` on reset endpoint |
| Verification token hashing | Code inspection | Verification tokens are SHA-256 hashed before DB insert (`auth.js:82`) | `skillrora/server/routes/auth.js:76-82` | **VERIFIED** | None | None |
| Escrow safety | Live health check + code + E2E | `escrowMode()` hardcoded to `'disabled'` (`blockchainVerifier.js:1-3`); all deposit/release/verification/dispute settlement routes reject mutations | `skillrora/server/services/blockchainVerifier.js`, `test:e2e` | **VERIFIED** | Smart contracts remain unaudited; do not enable escrow | Keep `ESCROW_MODE=disabled` until independent audit |
| Production logging | Code inspection | `auth.js`, `email.js`, `r2Storage.js` do not log secrets, tokens, or email bodies; `email.js` logs only error code | `git grep console\.` | **VERIFIED** | `server/index.js:106` logs full error objects via `console.error(err)` | Redact/structure logs in production |

---

## Phase 8 — Application Health

| Check | Method | Actual Result | Evidence | Status | Problem Identified | Recommended Fix |
|---|---|---|---|---|---|---|
| Local frontend availability | Read-only GET `http://localhost:5000/` | `HTTP 200` (`677` bytes); visually confirmed styled landing page in browser screenshot | Local server check + prior browser check | **VERIFIED** | Local only — production URL returned 404 | Deploy & verify production URL |
| Local backend health & routes | Read-only GET on `http://localhost:5000` | `/api/health` → `200` (`escrowMode: "disabled"`, `persistentStorageConfigured: false`), `/api/home` → `200` (`16554` bytes), `/api/does-not-exist` → `404` | Local HTTP probe | **VERIFIED** | Local dev instance does not use persistent storage env vars | Verify against live Render URL |
| Full API, auth, RBAC, escrow & Socket.IO E2E | Isolated server on `TEST_PORT=5099` with temp SQLite DB & temp uploads dir | **78 passed, 0 failed** (health, home, register, login, logout revocation, admin bootstrap, RBAC, disabled escrow, orders, milestones, offers, favorites, tickets, gig extras, projects, messages, recommendations, Socket.IO auth & room isolation) | `npm --prefix D:\Skillora\skillrora run test:e2e` with `TEST_PORT=5099` (exit `0`) | **VERIFIED** | Tested locally on isolated temp DB without live R2/SMTP | Run non-destructive smoke checks against live staging after deployment |
| Local `tests/e2e.mjs` default port note | Audit execution note | First E2E invocation omitted `TEST_PORT=5099` and defaulted to `5000` (the running local dev server), stopping at `admin bootstrap` (`403`) after creating one synthetic `e2e*@example.com` user in the **local dev DB** (`D:\Skillora\skillrora\server\skillrora.db`, never production) | `tests/e2e.mjs:4` (`TEST_PORT \|\| 5000`) | **VERIFIED** | `tests/e2e.mjs` defaults to port `5000` if `TEST_PORT` is omitted | Document `TEST_PORT` requirement clearly; local dev DB can be reset/deleted anytime |
| Live production application health | Read-only GET `https://skillrora.onrender.com` | **HTTP 404 Not Found** on both `/` and `/api/health` | `Invoke-WebRequest` | **FAILED** | Production site is not serving at `https://skillrora.onrender.com` | Confirm live hostname / deploy service |

---

## Access Required to Complete Blocked / Unverified Checks

To verify the remaining live infrastructure items, provide read-only/staging access for:
1. **Render:** Service URL, service ID, and read-only Render API key (or Dashboard review of Deploys, Logs, Environment Variable names, and Disk mount `/var/data`).
2. **Cloudflare R2:** Staging bucket name + separate staging backup bucket name, `R2_ENDPOINT` / `R2_ACCOUNT_ID`, and scoped least-privilege test `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (to test upload/download/delete of a single temporary test object and live backup/restore).
3. **SMTP:** Staging SMTP host/port/user/pass, sender `EMAIL_FROM`, and **one explicitly authorized test recipient email address**.
4. **Prior Production Database (if any):** An anonymized backup copy to verify migration upgrade compatibility and whether legacy local `uploads/` files must be migrated to R2.

---

## Phase 10 — Final Readiness Decision

### **Status: NOT READY FOR PRODUCTION**

### Blockers (must resolve before launch)
1. **Live Render service unavailable / unverified:** `https://skillrora.onrender.com` returns `404`; persistent disk mount, restart persistence, logs, and env var presence are unverified.
2. **Divergent Render Blueprints:** Root `render.yaml` is missing `R2_*` and `ADMIN_BOOTSTRAP_TOKEN` required by `validateProductionConfig()`.
3. **Cloudflare R2 unverified:** Live buckets, credentials, CORS policy, permissions, and off-site backup/restore have not been tested.
4. **SMTP unverified:** Live TLS, authentication, and actual email delivery have not been tested.
5. **Public Git history contains `skillrora/server/skillrora.db.bak`:** Present since commit `3d0ce72` (removed from HEAD in `f9ad0f0`, still in Git history).
6. **Unhandled async errors on R2 download routes:** `GET /api/files/public/:id` and `GET /api/files/:id/download-url` lack `try/catch` under Express 4.
7. **Socket.IO ignores `revoked_tokens`:** Logged-out tokens retain Socket.IO access until expiry.
8. **CSP disabled, unmounted rate limiters (`apiLimiter`, `passwordResetLimiter`), and raw `err.message` leakage.**
9. **Escrow & legacy uploads:** Keep `ESCROW_MODE=disabled` (unaudited contracts) and confirm whether any legacy local `uploads/` files require migration to R2.
