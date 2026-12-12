# Deployment guide

## Status

The current Render blueprint is configured for a paid web service with a 1 GB persistent disk at `/var/data`. This is not a ₹0/month deployment. Do not remove persistent storage to fit a free tier: Render's ephemeral filesystem can lose SQLite data and uploads during restarts or redeployments.

The service is intentionally not deployable as a production release until an operator supplies the required environment variables and independently verifies escrow. No deployment or production environment change was made as part of this release preparation.

## Render setup

1. Review the blueprint at the repository root and confirm the paid service/disk plan and expected ongoing cost in Render before creating resources.
2. Set `APP_URL` to the final HTTPS origin and `CORS_ORIGIN` to the exact browser origin.
3. Keep `SQLITE_PATH=/var/data/skillrora.db` and `UPLOADS_PATH=/var/data/uploads`; both must be on the persistent disk.
4. Render generates `JWT_SECRET`. Set a unique `ADMIN_PASSWORD` using the provider's secret manager.
5. Build and start commands are `npm ci --include=dev && npm run build` and `npm start`. The health check is `/api/health`.
6. Configure email and the public WhatsApp support number as described in [customer support configuration](SUPPORT.md).
7. Leave production launch blocked until real escrow contracts, on-chain dispute settlement, payment authorization, and independent review are complete. Setting `ESCROW_MODE=onchain` alone is not sufficient.

The application aborts production startup if `APP_URL`, `CORS_ORIGIN`, `SQLITE_PATH`, or `UPLOADS_PATH` is missing, or if escrow resolves to simulated mode. `SQLITE_PATH` and `UPLOADS_PATH` being set is not proof that the mount is actually durable; verify the disk in the hosting dashboard and test persistence with a controlled restart before accepting traffic.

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
| `ESCROW_MODE` | Production refuses `simulated`; `onchain` still requires external implementation review |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | SMTP delivery configuration |
| `VITE_SUPPORT_WHATSAPP_NUMBER` | Public business number, international digits only; bundled into the frontend |

Never put private keys, passwords, SMTP credentials, or JWT secrets in frontend variables, source files, issue reports, or logs. `PRIVATE_KEY` must not be configured for this application until its escrow contract and release flow have been independently audited.

## Smoke check

After an explicitly authorized deployment:

1. Confirm `/api/health` returns HTTP 200 and reports the expected escrow mode and storage configuration.
2. Create a test account; verify the email and reset workflows against the configured provider.
3. Create and reply to a support ticket; verify ownership, admin authorization, notifications, and email delivery.
4. Restart the service in a controlled maintenance window and verify the same test data and files still exist.
5. Do not test simulated escrow with real funds. Real chain interactions require a separate approved test plan and independent review.

## Rollback

1. Stop or disable new order/payment activity.
2. Restore the last verified application image/commit without changing production secrets.
3. Restore the latest known-good SQLite backup and uploads from the same recovery point; do not restore a database without its corresponding files if those are needed.
4. Verify database integrity, migrations, and `/api/health` before reopening traffic.
5. Record any discrepancy and notify affected users through the approved incident channel.

Do not roll back by deleting or overwriting the persistent disk. See [database backup and recovery](DATABASE.md).
