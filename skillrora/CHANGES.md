# Historical implementation notes

These notes describe changes already present in the initial repository upload, not a verified production release. The current release-candidate changes and blockers are in [CHANGELOG.md](CHANGELOG.md) and [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md).

Startup / build
- Removed unresolvable `file:` dependencies (`fiverr-clone`, `skillrora-workspace`); added missing `socket.io` and `dotenv`; dropped unused deprecated `csurf`; upgraded `multer` to 2.x.
- Render build now installs devDependencies (Vite was skipped when NODE_ENV=production).
- Database migrations run automatically on boot (they used to be manual, so offers/milestones/tickets/etc. crashed with "no such table"). Fixed init order (escrow columns were altered before the table existed) and the unique tx-hash index (empty hashes no longer collide).
- Added `.env.example`; removed `.env` and `.db` files from the package.

Security / auth
- `offers`, `tickets`, `favorites`, `milestones`, `gig_extras` now require login and check ownership/role (they previously always returned 401 or had no auth at all). Ticket admin check fixed.
- Socket.IO requires a JWT; users can only join their own `user:<id>` room or conversations they belong to.
- Production seed credentials are addressed in the current release-candidate notes; production now requires an operator-configured admin password.
- Verification link uses `APP_URL`/request host instead of hardcoded localhost.

Escrow / payments
- Verifier rewritten for ethers v6 (BigInt amounts, async confirmations, ERC-20 and native deposits, returns sender).
- Amount, token, network and recipient are derived from the order on the server, tx-hash replay is rejected.
- `db.transaction` (doesn't exist in node:sqlite) replaced with `withTransaction`.
- Simulated escrow mode so the full flow works without a blockchain; `GET /api/payments/escrow/config`.
- Milestone, payments and workspace escrow routes share one implementation.

Bugs
- `/api/home` route (Home page data) and `/api/auth/logout` added/fixed.
- Recommendations crashed on a double-quoted SQL literal; removed the duplicate copy of the service that lived in `src/`.
- Favorites for gigs/freelancers use a new `favorite_items` table (old gig-only `favorites` table schema conflicted).
- Offers: added list and seller accept/decline. Milestones: added list endpoint.

# UI / usability audit fixes (Home page)
1. "Create a Service" CTA is now a solid white `sk-btn-inverse` button (was a thin outline on dark).
2. Type scale reduced to 10 sizes (12/13/14/15/16/18/20/24/28/32) across the app; tokens added to `:root`.
3. One-off text colours replaced by theme tokens (danger, muted, warning); red footer admin link now inherits the footer link colour.
4. Corner radii reduced to 6 / 8 / 12 / 14 / 20 / pill.
5. Sub-12px text raised to 12px.
6. Footer column headings are `h3` (no more H2 -> H4 skip); CSS covers both.
7. Wallet button restyled as a quiet secondary (transparent, neutral hover, focus ring) so "Sign up" is the only primary action.
8. Job cards: more bottom padding, metadata row pinned to the bottom and allowed to wrap.
9. Category cards: tags pinned to the bottom so rows align regardless of description length.
10. Testimonials / FAQ headings share size (24px) and a 36px-high header row, so they align.
