# Deployment guide

## Status

The current Render blueprint is configured for a paid web service with a 1 GB persistent disk at `/var/data`. This is not a ₹0/month deployment. Do not remove persistent storage to fit a free tier: Render's ephemeral filesystem can lose SQLite data and uploads during restarts or redeployments.

The service is intentionally not deployable as a production release until an operator supplies the required environment variables and independently verifies escrow. No deployment or production environment change was made as part of this release preparation.

## Render setup

1. Review the blueprint at the repository root and confirm the paid service/disk plan and expected ongoing cost in Render before creating resources.
2. Set `APP_URL` to the final HTTPS origin and `CORS_ORIGIN` to the exact browser origin.
3. Keep `SQLITE_PATH=/var/data/skillrora.db` and `UPLOADS_PATH=/var/data/uploads`; both must be on the persistent disk.
4. Render generates `JWT_SECRET`. Set a unique `ADMIN_PASSWORD` using the provider's secret manager. Keep `ESCROW_MODE=disabled`.
5. Configure SMTP and R2 in Render's secret manager. Use a private, dedicated `R2_BACKUP_BUCKET_NAME` different from `R2_BUCKET_NAME`; production startup requires this bucket for automatic database snapshots.
6. Build and start commands are `npm ci --include=dev && npm run build` and `npm start`. The health check is `/api/health`.
7. Configure the public WhatsApp support number as described in [customer support configuration](SUPPORT.md).
8. Leave production launch blocked until real escrow contracts, on-chain dispute settlement, payment authorization, and independent review are complete. Escrow remains unavailable in this release.

The application aborts production startup if required application, SMTP, R2 upload/backup settings are missing, the R2 backup bucket is not separate, secrets are too weak, or `ESCROW_MODE` is not exactly `disabled`. It also creates and verifies a startup SQLite backup before accepting traffic. `SQLITE_PATH` and `UPLOADS_PATH` being set is not proof that the mount is actually durable; verify the disk in the hosting dashboard and test persistence with a controlled restart before accepting traffic.

The private R2 file API is mounted at `/api/files`; production never serves the legacy `/uploads` directory as static content. Before deploying over an installation with local `/uploads/...` references, migrate and verify those objects in R2 and update their database references. No automatic legacy-upload migration is included.

## Required configuration

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `production` on Render |
| `APP_URL` | Public HTTPS URL used in verification and reset links |
| `CORS_ORIGIN` | Exact allowed frontend origin |
| `JWT_SECRET` | Secret used to sign sessions; generate a strong random value |
| `SQLITE_PATH` | SQLite database file on persistent storage |
| `UPLOADS_PATH` | Private upload directory on persistent storage |
| `ADMIN_PASSWORD` | Initial admin credential when the database has no admin user |
| `ADMIN_BOOTSTRAP_TOKEN` | Optional one-time admin bootstrap endpoint secret; omit to disable that endpoint |
| `ESCROW_MODE` | Must be `disabled`; payment and escrow are not available in this release |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | SMTP delivery configuration |
| `R2_ACCOUNT_ID` or `R2_ENDPOINT` | Cloudflare R2 endpoint configuration |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Server-side R2 credentials |
| `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | Application upload bucket and public base URL |
| `R2_BACKUP_BUCKET_NAME` | Dedicated private SQLite backup bucket; must differ from `R2_BUCKET_NAME` |
| `VITE_SUPPORT_WHATSAPP_NUMBER` | Public business number, international digits only; bundled into the frontend |

`RPC_POLYGON_AMOY`, `RPC_ETHEREUM_SEPOLIA`, `RPC_ARBITRUM_SEPOLIA`, and `PRIVATE_KEY` are only for local/testnet contract development. They are not used by the application escrow flow and must not be configured in production.

Never put private keys, passwords, SMTP credentials, or JWT secrets in frontend variables, source files, issue reports, or logs. `PRIVATE_KEY` must not be configured for this application until its escrow contract and release flow have been independently audited.

## Smoke check

After an explicitly authorized deployment:

1. Confirm `/api/health` returns HTTP 200 and reports the expected escrow mode and storage configuration.
2. Create a test account; verify the email and reset workflows against the configured provider.
3. Confirm the startup backup appears in the private R2 backup bucket and run a restore to a new path; do not overwrite the live database.
4. Create and reply to a support ticket; verify ownership, admin authorization, notifications, and email delivery.
5. Restart the service in a controlled maintenance window and verify the same test data and files still exist.
6. Do not send funds or treat app payment records as evidence of settlement.

## Rollback

1. Stop or disable new order/payment activity.
2. Restore the last verified application image/commit without changing production secrets.
3. Restore the latest known-good SQLite backup and uploads from the same recovery point; do not restore a database without its corresponding files if those are needed.
4. Verify database integrity, migrations, and `/api/health` before reopening traffic.
5. Record any discrepancy and notify affected users through the approved incident channel.

Do not roll back by deleting or overwriting the persistent disk. See [database backup and recovery](DATABASE.md).
