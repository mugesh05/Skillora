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

1. **Critical — no production escrow:** deposit, release, and dispute settlement endpoints are disabled; the contracts have no repository-backed security test suite and no independent professional audit. Do not accept real funds or set the release ready.
2. **High — live durability is unverified:** daily SQLite snapshots are created in a dedicated R2 bucket with integrity checks and seven-day retention, but live bucket access, Render disk persistence, and an operator restore are not tested.
3. **High — SMTP is unverified:** production startup requires SMTP configuration, but no real verification, reset, ticket, or reply email was sent in this environment.
4. **High — browser/device audit outstanding:** there are no executed desktop/tablet/mobile browser results covering the requested journeys.
5. **High — external service configuration:** production SMTP, R2 upload and backup buckets, support WhatsApp number, Render secrets, and persistent storage require owner setup and independent verification.
6. **Pending — CI and dependency audit:** the observed workflow run did not finish its E2E step; record a successful run on the final release commit before considering release.

## Deployment and rollback

Follow [deployment](DEPLOYMENT.md) only after the blockers above are resolved and the owner explicitly authorizes production changes. Rollback steps are also documented there. No production deployment or release tag is authorized by this preparation task.
