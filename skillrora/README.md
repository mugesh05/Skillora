# Skillrora 1.0.0

Skillrora is a React/Vite freelance marketplace with an Express API and SQLite storage. **This branch is a release candidate, not an approved production release.** Real escrow settlement, dispute refunds, email delivery, persistent hosting storage, and production deployment require the external setup and verification described below.

## Local setup

Requirements: Node.js 22.13 or later and npm. The backend uses `node:sqlite`, which is available without an experimental flag starting in Node.js 22.13.

```powershell
npm ci --include=dev
Copy-Item .env.example .env
npm run build
npm start
```

The app is served at `http://localhost:5000`. For Vite hot reload, run `npm run dev` in a second terminal; the API listens on port 5000.

Configure local values in `.env` before using persistent local accounts or email. `JWT_SECRET` must be a long, random value. Never commit `.env`, database files, or uploads.

## Tests

Start the API with a disposable test database in one terminal:

```powershell
$env:NODE_ENV = 'test'
$env:SQLITE_PATH = "$env:TEMP\skillrora-test.db"
npm start
```

In another terminal:

```powershell
npm run test:e2e
```

The end-to-end suite requires a fresh local database and exercises auth, orders, simulated escrow, ticket authorization, messaging, notifications, and sockets. It is not proof of on-chain payment safety or deployment health.

## Production and hosting

The Render blueprint defines a persistent disk and health check, but requires a paid Render plan. The service refuses to start in production unless its public URLs and persistent database/upload paths are configured and `ESCROW_MODE` is not simulated. **Do not configure `onchain` for real customer funds:** this repository contains no escrow contract, and dispute refund/release settlement is not production-ready.

Read [deployment and environment setup](docs/DEPLOYMENT.md), [database backup and recovery](docs/DATABASE.md), [customer support configuration](docs/SUPPORT.md), [security reporting](SECURITY.md), and the [production launch checklist](docs/RELEASE_CHECKLIST.md).

## Release status

The `release/v1.0` branch is being prepared. No production deployment or `v1.0.0` tag is authorized by this change. See [CHANGELOG.md](CHANGELOG.md) for implemented changes and [known limitations](docs/RELEASE_CHECKLIST.md#known-blockers).
