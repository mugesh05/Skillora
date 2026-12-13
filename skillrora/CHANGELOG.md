# Changelog

## 1.0.0 — release candidate

### Added
- Customer/freelancer support tickets with categories, priority, paginated history, admin status/assignment/replies, and ticket reply history.
- Help Center and optional, explicitly configured WhatsApp contact link.
- Configurable SMTP delivery with bounded retries and privacy-safe delivery logging for verification, password reset, ticket creation, and admin replies.
- SQLite token revocation on logout and one-way token hashing for verification/reset tokens.
- Render health check, persistent disk configuration, and configurable SQLite/upload paths.
- Release deployment, support, backup/recovery, security disclosure, and launch checklist documentation.

### Security and reliability
- Production startup rejects simulated escrow and missing production URL/storage configuration.
- Fresh production databases no longer receive demo user/content seed data; an admin password must be configured.
- Migration failures other than recognized idempotent schema changes now fail startup.
- Admin on-chain dispute settlement is disabled until real transfer/refund settlement exists.
- Payment UI and Help Center no longer describe simulated states as confirmed transfers.
- End-to-end test process now exits non-zero when assertions fail.

### Not included / release blockers
- No escrow smart contract, independent contract audit, automated on-chain refund, or verified production payment settlement.
- Automated order/payment/delivery/completion emails and durable outbox/deduplication.
- Full cross-device browser/accessibility verification and production deployment validation.
- `v1.0.0` release tag and production deployment.
