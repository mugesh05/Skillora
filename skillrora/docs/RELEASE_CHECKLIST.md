# Skillrora 1.0.0 production launch checklist

This is a release candidate checklist. A checked build or CI result does not override any blocked security or operations gate.

## Release gates

- [ ] Production build succeeds in CI.
- [ ] CI completes successfully, including dependency audit and API end-to-end tests.
- [ ] Authentication/authorization and critical support tests pass.
- [ ] Real payment/escrow and dispute settlement are implemented, independently verified, and tested on the intended networks.
- [ ] Customer support ticket workflow is tested for clients, freelancers, admins, ownership, assignment, replies, pagination, rate limits, and error states.
- [ ] Existing buyer/freelancer chat, notifications, order links, and private attachments are verified with real browser testing.
- [ ] No known critical/high security issue remains unresolved.
- [ ] Persistent database and uploads survive a controlled restart; backup and restore are tested.
- [ ] Render health check succeeds using reviewed production configuration.
- [ ] Required environment variables and external services are documented and configured.
- [ ] Manual browser checks pass at mobile, tablet, and desktop sizes for the critical user journeys.
- [ ] Authorized reviewer approves release branch; release tag is created only after all gates pass.

## Smoke test checklist

- [ ] Landing, signup, login, reset, and account mode selection.
- [ ] Client/freelancer dashboards, marketplace search, profile, reviews, gig/project creation.
- [ ] Order creation, milestones, payment authorization, delivery, revisions, completion.
- [ ] Messages, attachment access, unread counts, notifications, and notification destinations.
- [ ] Customer support ticket creation/history and admin filters/assignment/reply/close.
- [ ] Admin dashboard and role boundaries.
- [ ] Keyboard-only navigation and responsive layout checks.
- [ ] Restart, SQLite integrity check, and uploaded-file persistence.
- [ ] Browser console and server logs reviewed without exposing secrets or customer data.

## Known blockers

1. **Critical — no production escrow:** Render previously configured simulated payments. Startup now refuses simulated production mode, but there is no escrow contract in this repository and on-chain dispute settlement/refunds are not implemented. Do not accept real funds or set the release ready.
2. **High — data durability must be verified:** the Render blueprint specifies a paid persistent disk. A successful health response only confirms configured paths, not that the host volume is mounted or backups restore. No live deployment or persistence test was performed.
3. **High — incomplete notifications:** email is available for verification, password reset, ticket creation, and admin replies when SMTP is configured. Order/payment/delivery/completion emails and durable deduplication are not implemented.
4. **High — no automated browser/device audit:** the repository has API/socket end-to-end tests but no complete Playwright UI suite or verified mobile/tablet/desktop test results.
5. **High — external service configuration:** production SMTP, support WhatsApp number, Render secrets, persistent storage, and escrow network/contract configuration require owner setup and independent verification.
6. **Pending — dependency audit and CI:** outcomes must be recorded from the release branch after the workflow completes.

## Deployment and rollback

Follow [deployment](DEPLOYMENT.md) only after the blockers above are resolved and the owner explicitly authorizes production changes. Rollback steps are also documented there. No production deployment or release tag is authorized by this preparation task.
