# Final audit, cleanup and test report, 11 December 2026

**Scope:** the new platform in `marketplace/`, tested on the private test setup only:
- MySQL on 127.0.0.1:3307;
- the API on :4000;
- the web app on :3000;
- the provider sandbox on :4010.

**Not touched:** the live PHP site, its databases and its backup. No production migration, deployment, real payment, refund, courier booking or email.

**Related documents:**
- `docs/BACKUP-INSPECTION-2026-12-11.md`: what the old site backup contains.
- `docs/DEPLOYMENT-STAGING.md`: what to upload to Hostinger, the database setup, and staging deployment and rollback.
- `docs/QA-REPORT-2026-12-11.md`: the previous QA round.

---

## 1–6. Files

**How files were counted:** every file under `marketplace/` except `node_modules`, `.next*`, `dist`, `.devdb` (test database and logs), `apps/api/storage` (uploaded test files), test output folders and `.cache`. Both local `.env` files are included in the count.

| | Count |
|---|---|
| 1. Source files before cleanup | **288** (plus a 702 MB `.cache` folder of 3,831 non-source files) |
| 2. Source files after cleanup | **296** (8 added, 0 removed; see below) |
| 3. Empty files found / removed | **0 / 0**. The empty `infra/` folder now holds the server templates. |
| 4. Duplicate files found / removed | **0 / 0** in this round. The duplicate `rollback.sql` was removed in the previous round. |
| 5. Unnecessary items removed | 4 (listed below) |
| 6. Kept because their purpose needs your decision | 6 (listed below) |

**Added (8):**
- `eslint.config.mjs`: code-quality checks.
- `apps/api/tsconfig.jest-esm.json`: lets the unit tests load the updated HTML cleaner.
- `apps/web/src/app/icon.svg`: site icon; the old icon link was broken.
- `infra/pm2/ecosystem.config.cjs`: keeps the API and web app running on the server.
- `infra/nginx/test.mrsmuraari.com.conf`: web server config for the staging address.
- `docs/BACKUP-INSPECTION-2026-12-11.md`, `docs/DEPLOYMENT-STAGING.md` and this report.

Created earlier in this session (already counted in the 288): `apps/api/.env.staging.example`, `apps/web/.env.staging.example`, `apps/api/src/scripts/check-providers.ts`, `apps/web/src/lib/tracking.ts`, `apps/web/src/components/Analytics.tsx`, `apps/web/src/components/TrackPurchase.tsx` and `tests/e2e/tracking.spec.ts`.

**Removed (all checked first):**
1. **`.cache/` (702 MB):** the npm download cache and temporary files from the first install on 10 Dec. Nothing referred to it, and npm uses its own cache in `AppData`. It can all be downloaded again.
2. **`apps/web/.next-tracking/`:** temporary build output from the tracking test server.
3. **The `socket.io-client` package in the web app:** nothing imports it, because the panels poll for updates instead. Removing it also cleared 3 "high" security warnings.
4. **Dead code in tests:** an unused unauthenticated request in `tests/import/imp-test-misc.mjs`, and 22 unused imports or variables across 10 test scripts. One unused import (`Header`) in `cms.controller.ts`.

**Kept, needing your decision:**
1. **`apps/api/src/common/infra/realtime.gateway.ts` and `NEXT_PUBLIC_REALTIME_URL`:** the API's live-update channel. The web app doesn't use it yet. Keep it for later, or remove it.
2. **`apps/api/src/worker.ts`:** the background job worker. It's needed only if Redis is added; without Redis, jobs run inside the API.
3. **`apps/web/public/`:** empty, but Next.js expects the folder.
4. **`apps/web/src/content/refund-policy.html`:** the fallback text for the refund policy page, used when the admin hasn't saved one.
5. **`tests/import/test10.xlsx`:** the Excel file used by the 10-product import test.
6. **Backups of files I changed, outside the project** (in the session's temporary folder): copies of `.env`, `package.json` and `package-lock.json` taken before edits. They contain only development values, never live ones. You can delete them when you no longer need to undo anything.

---

## 7. Database (development database only)

| Check | Result |
|---|---|
| Prisma schema vs. database | **Identical.** `prisma migrate diff` produced an empty migration. |
| Migration history | 2 of 2 applied, "Database schema is up to date" |
| Tables / foreign keys / indexes | 77 (76 + `_prisma_migrations`) / 71 / 233 |
| Duplicate or redundant indexes | **None** (no index is a copy or leading part of another) |
| Unused or obsolete tables | None. Every table belongs to a Prisma model. |
| Data | **All test data from these sessions:** products 147 (105 named as tests), orders 72, customers 22, sellers 35, affiliates 24, categories 8, admin 1 |

**Recommendations**
- **Development database:** leave it as it is. The automated tests rely on its admin and categories, and nothing in it is real.
- **Staging and live:** these will start from an **empty** database built by the migrations (`DEPLOYMENT-STAGING.md` §4), so none of this test data travels.
- **Starting fresh:** if you ever want a clean development database, drop and recreate `mrsmuraari_market_dev` with your approval. I haven't deleted anything.
- **Order cancellation:** a cancelled order triggers two commission handlers (`order.cancelled` and `order.status`). Both check the current status and a unique key, so the reversal happens only once. It was tested and is harmless, but worth knowing.

---

## 8. Tests (final run, after all fixes)

| Check | Result |
|---|---|
| ESLint (`npm run lint`, new) | **0 problems** (was 36 errors, 4 warnings) |
| Next.js build lint | 0 problems (7 fixed) |
| Type-check, API and web | pass |
| Production build, API and web | pass |
| Unit tests (Jest) | **55 / 55** |
| API flows and product import (`tests/run.mjs all`) | **18 / 18 scripts**: 394 checks, then the 1 failure fixed and re-run, 45 / 45 |
| Bulk import (1,000 products × 3 variants) | **9 / 9** |
| Browser tests (desktop, tablet, mobile; all four portals) | **23 / 23**, plus re-runs of the changed pages: portals 4 / 4, admin/layout/tracking 6 passed (2 skipped: the tracking-server part, which passed in the full run) |
| Provider connection check | Razorpay, SMTP and Shiprocket OK against the sandbox; Google NOTE (can't be checked without a browser) |
| Dependency audit (production) | 14 left (7 high, 7 moderate), down from 19. All are build-time only or not reachable; see §11. |

All four portals were exercised in the browser: shop (search, product, bag, checkout, account, filters), admin (all 24 menu pages), seller (sign-up, approval, pages, add product) and affiliate (apply, dashboard, pages, sign in again).

---

## 9. Errors fixed in this round

1. **Admin voice announcements could stop for good.** On Android Chrome, `new Notification()` throws an error. Inside the old `async` Promise callback that error was swallowed, the announcement never finished, and the queue stayed blocked. Rewritten so it always finishes (`VoiceAnnouncer.tsx`).
2. **HTML cleaner let `javascript:` links through:** the sanitize-html package. Our settings already limited links to http/https/mailto/tel; upgraded to 2.18.2 anyway.
3. **CSV reader could be abused** through a crafted column name (prototype pollution) in the admin PIN-code import: csv-parse upgraded to 7.0.3. The PIN-code and product imports were re-tested.
4. **Site icon was missing:** every page asked for `/favicon.ico` and got a 404. Added a branded icon.
5. **Internal links reloaded the whole page** (7 links in the shop, seller and affiliate pages): changed to Next.js links.
6. **Outdated route patterns** (`media/(.*)`, `forRoutes('*')`) caused start-up warnings and will stop working in the next framework version. Updated; image serving and the store middleware were re-checked.
7. **An odd invisible character in the import service and a needless escape in the UPI check:** cleaned up, with the same behaviour.
8. **Two timing-sensitive tests** (affiliate commission after cancelling, seller product save) failed now and then. They now wait for the result; the app itself was correct.
9. **Node version not stated:** set to 20.19+ or 22.12+, which the updated HTML cleaner needs.
11. **Typing before a page finished loading was lost.** On `/affiliate/apply` the form reloaded its plan list just after the page became interactive, which wiped anything typed in the first moments. Any page that redraws early had the same risk. **Failed product images showed the browser's broken-image icon** over the branded placeholder. Both are fixed by `components/PageReady.tsx` on every page. Tested by `tests/e2e/page-ready.spec.ts` on desktop, tablet and mobile (45 of 45 over 3 repeats), and confirmed to fail when the fix is switched off.
10. **Earlier in this session (staging configuration):**
    - `APP_ENV` (production / staging / development).
    - The API refuses live Razorpay keys outside production.
    - Real courier bookings are blocked outside production.
    - Gmail on port 587 forces TLS.
    - A read-only provider check script.
    - Facebook Pixel and Google tag support, which loads only on the live site or with separate test IDs, sends the purchase event once per order, and refuses malformed IDs.
    - Staging `.env` templates.
12. **Later on 11 December (security and reliability):**
    - **Private files were reachable at public addresses.** KYC documents, payment screenshots, product-import spreadsheets (with purchase prices) and the uploaded old-site database export were stored in the public `/media` folder. The earlier KYC block could be bypassed with `%2D`, an encoded slash or a double slash. They now live in a separate private folder (`STORAGE_PRIVATE_DIR`, default `apps/api/storage-private`) that no URL can reach, opened only through audited admin endpoints. A second check decodes and normalises every `/media` address. Existing files were moved automatically (151 test files).
    - **Admins could not see payment screenshots** for UPI / bank upgrades. Added "View proof" (private, audited). The status filter now includes "Awaiting approval (UPI / bank)", where those requests actually sit.
    - **Uploads trusted the type the browser claimed.** Pictures and PDFs are now checked against their real contents, and each upload takes only its own types (review photos, profile photos and product images: pictures only; KYC and payment proofs: PDF, JPG or PNG).
    - **Shiprocket login token was saved in the admin courier log.** Now hidden like the password. The API also logs in again by itself if Shiprocket rejects a token early, shares one login between simultaneous calls and renews the token after 8 days.
    - **Voice alerts would read out an old backlog** (405 queued in the test database) the next time an admin turned voice on, or every morning after quiet hours. Announcements older than 30 minutes now expire; claiming one is atomic, so two open tabs never both play it.
    - **Rate-limit refusals showed "ThrottlerException: Too Many Requests"** to customers. Now: "Too many attempts. Please wait a few minutes and try again."
    - Tests added: `apps/api/test/shiprocket-auth.spec.ts` (7), `apps/api/test/upload-check.spec.ts` (11), a rate-limit message test, `tests/e2e/uploads.spec.ts` (KYC and payment proof, 2), `tests/e2e/voice.spec.ts` (1). Unit tests 74/74, API and import scripts 18/18, bulk import passed, browser tests passed.
13. **iThink Logistics, tracking separation and brand colours (11 December):**
    - **iThink rebuilt on its API v3** (every call is a POST carrying the access token and secret key; an HTTP 200 with `"status":"error"` counts as a failure). Supported: warehouses, PIN code check, rates, forward booking with AWB, labels, manifest, tracking, cancellation, NDR re-attempt and **return pickups** (new). The order date is sent in Indian time as `YYYY-MM-DD HH:MM:SS`, matching the old PHP integration; confirm it on staging. New database columns for return pickups: migration `20261211090000_return_pickup` (rollback in `prisma/rollbacks/`). Real bookings stay blocked outside production unless `SHIPPING_LIVE_BOOKINGS=true`. Tested against the local sandbox only (`tests/api/ithink.mjs`, 21 checks).
    - **Checkout refused phone numbers written as "+91 98765 43210"** or with a leading 0. Numbers are now reduced to the 10-digit mobile before checking.
    - **The old PHP site saves the iThink access token and secret key in plain text in its database log.** The PHP code was not changed; treat those iThink credentials as exposed and issue new ones for the new platform.
    - **Tracking:** the live Facebook Pixel (1280683672855995) and Google tag (GT-KFGVTXQB) are refused anywhere except the live site, even if someone enables tracking on staging. `apps/web/.env.live.example` holds them for the live server.
    - **Google sign-in** uses the pop-up flow: only "Authorised JavaScript origins" (`https://test.mrsmuraari.com`) are needed, no redirect URI. The Client ID is not in the backup files (it is stored in the old site's database settings), so it must be copied from the old CMS.
    - **Brand colours:** Obsidian Purple `#240E4E` and Sunburst Yellow `#FFE956` are now the main colours across the shop, admin, seller and affiliate portals, sign-in screens, site icon, emails, invoices and the Razorpay payment window. Yellow is used only with purple text (contrast 13.7:1); purple text on white is 16.8:1. Checked at desktop, tablet and mobile.

---

## 10. Module completion (only tested features count)

| Module | % | Not yet tested |
|---|---|---|
| Storefront | 92% | Your own look over the design on a real phone |
| Admin panel | 93% | Every individual button on every page |
| Seller portal | 92% | KYC document upload in the browser |
| Affiliate portal | 90% | Buying a plan with Razorpay in the browser |
| Backend APIs | 93% | AI assistant, background worker with Redis, voice announcements on a real device |
| Database and Prisma | 95% | Migration of the real old data (needs an export) |
| Authentication and security | 94% | A real Google client on the staging address |
| Cart and checkout | 92% | Real Razorpay test keys |
| Orders and payments | 89% | Real Razorpay test keys and webhooks |
| Logistics | 82% | A real Shiprocket API user (login, pickup list, rates; bookings stay blocked) |
| Search and filters | 85% | Ranking on a real OpenSearch |
| Tracking (Pixel / Google tag) | 85% | Separate test IDs on staging |
| Testing and code quality | 92% | No Git repository, so no automatic test runs |

---

## 11. Remaining issues

1. **Imitated services:** payments, couriers and Google sign-in were tested against the local imitation. They need real test accounts on staging.
2. **Old data:** no database export exists, so the old data hasn't been dry-run migrated.
3. **Remaining dependency warnings:**
   - Prisma command-line tool (build-time; fixed only by the Prisma 7 major upgrade).
   - PostCSS inside Next.js (build-time; Next 16).
   - The Excel reader's zip code (not reachable; files are read in memory).
4. **Two email setups:** Hostinger mail (465/SSL) in the old site's files, and Gmail (587/TLS) in its admin settings. Pick one for the new platform.
5. **No Git repository** in the project folder.
6. ~~Lost typing~~ and ~~broken-image icons~~: fixed after this report (see §9, item 11).
7. **Sign-up limits:** limits for visitors who aren't signed in depend on nginx setting `X-Forwarded-For`. The nginx template does this.

## 12. Production readiness

- **Ready for staging:** yes, once a VPS and the staging test credentials exist. The code builds, passes every test and refuses unsafe settings.
- **Ready for the live site:** not yet. That still needs:
  - a successful staging run with real test accounts;
  - a dry run of the old data from an export;
  - your approval to run the database migrations on production and to deploy.

## 13–17. Deployment

See **`docs/DEPLOYMENT-STAGING.md`** for:
- what to upload (Category 1);
- what is optional (Category 2);
- what must never be uploaded (Category 3);
- database setup, fresh install vs. old-data import;
- Hostinger and server requirements (a VPS is recommended, Node.js 22, MySQL 8);
- the step-by-step staging deployment and the rollback table.
