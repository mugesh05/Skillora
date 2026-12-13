# Skillrora 1.0.0

Skillrora is a React/Vite freelance marketplace with an Express API and SQLite storage. **This branch is a release candidate, not an approved production release.** Payment and escrow are disabled; the Solidity contracts are not independently audited and must not be used to accept customer funds.

## Local setup

Requirements: Node.js 22.13 or later and npm. The backend uses `node:sqlite`, which is available without an experimental flag starting in Node.js 22.13.

```powershell
npm ci --include=dev
Copy-Item .env.example .env
npm run build
npm start
```

The app is served at `http://localhost:5000`. For Vite hot reload, run `npm run dev` in a second terminal; the API listens on port 5000.

Configure local values in `.env` before using persistent local accounts or email. `JWT_SECRET` must be a long, random value. Never commit `.env`, database files, backups, or uploads.

## Tests

Start the API with a disposable test database in one terminal:

```powershell
$env:NODE_ENV = 'test'
$env:SQLITE_PATH = "$env:TEMP\skillrora-test.db"
$env:UPLOADS_PATH = "$env:TEMP\skillrora-test-uploads"
npm start
```

In another terminal:

```powershell
npm run test:e2e
npm run test:security
npm run test:config
npm run test:backup
npm run test:secrets
npm run build
npm audit --audit-level=high
```

The end-to-end suite requires a fresh local database and exercises auth, order guards, disabled escrow paths, ticket authorization, messaging, notifications, and sockets. Backup tests use a disposable SQLite database and a mocked R2 client; they do not prove live R2, Render, SMTP, or on-chain behavior.

## Production and hosting

The Render blueprint defines a persistent disk and health check, but requires a paid Render plan. Production startup requires public URLs, durable database/upload paths, SMTP, R2 upload and dedicated backup bucket configuration, strong secrets, and `ESCROW_MODE=disabled`. The service creates a startup database snapshot and schedules daily backups with seven-day retention. Live storage and email have not been verified.

The repository contains Solidity contract source, but no independently audited or production-integrated escrow flow. Do not configure production signing keys or accept customer funds.

Read [deployment and environment setup](docs/DEPLOYMENT.md), [database backup and recovery](docs/DATABASE.md), [customer support configuration](docs/SUPPORT.md), [security reporting](SECURITY.md), and the [production launch checklist](docs/RELEASE_CHECKLIST.md).

## Release status

The `release/v1.0` branch is being prepared. No production deployment or `v1.0.0` tag is authorized by this change. See [CHANGELOG.md](CHANGELOG.md) for implemented changes and [known limitations](docs/RELEASE_CHECKLIST.md#known-blockers).
