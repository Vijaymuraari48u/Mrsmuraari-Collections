# Staging deployment checklist (Hostinger)

> **Using the Hostinger Business plan (Node.js apps from GitHub)?** Follow `DEPLOYMENT-HOSTINGER-BUSINESS.md` instead. This guide is for a VPS.

This sets the new platform up on a **separate test address**, `test.mrsmuraari.com`. The live PHP site at mrsmuraari.com stays exactly as it is: same files, same database, same DNS records. Nothing here has been run yet, and every step needs your go-ahead.

---

## 1. Can your Hostinger plan run it?

The new platform is not PHP. It needs two Node.js programs running all the time: the website (Next.js) and the API (NestJS). nginx sits in front of them, and they need MySQL 8.

| Hostinger option | Suitable? | Why |
|---|---|---|
| Shared / Premium / Business web hosting (PHP) | **No** | Runs PHP only. No long-running Node.js programs. |
| Hostinger "Node.js web app" hosting (on some Business/Cloud plans) | **Not recommended** | Made for one Node app. This platform needs two, plus a reverse proxy and a persistent upload folder. Check hPanel to see whether your plan offers it, but expect limits. |
| **Hostinger VPS (KVM 2 or higher), Ubuntu 24.04** | **Yes, recommended** | Full control: Node.js 22, nginx, MySQL 8, PM2, free HTTPS (Let's Encrypt). |

I can't see your Hostinger account, so I can't confirm your plan. If it is ordinary web hosting, a VPS is needed for the new platform. The PHP site can stay on its current plan.

**What the evidence says about your current plan.** It points to **shared web hosting**, not a VPS:
- **The `test.mrsmuraari.com` subdomain:** it was created with document root `/public_html/test`. That is how hPanel sets up a PHP/static site folder; a VPS has no `public_html`.
- **Database names:** they carry the shared-hosting account prefix `u694130891_`.
- **The old backup:** it contains copies from Hostinger's shared file manager (`srv1640-files.hstgr.io`).

Uploading the new platform into `/public_html/test` would therefore **not run it**. That folder can only serve PHP and static files, and the platform needs two Node.js programs running all the time.

**Your options for `test.mrsmuraari.com`**

| Option | What it means | Verdict |
|---|---|---|
| A. Hostinger VPS (KVM 2+) | New server. Later, in hPanel → DNS, point the `test` record (A record) at the VPS address instead of the shared server. The live site's records stay unchanged. | **Recommended.** Everything in this guide is written for it. |
| B. Hostinger "Node.js web app" on your plan | Only if hPanel → Websites → Add website offers "Node.js app" for your plan. It hosts **one** Node program, while this platform has two (website and API) plus an upload folder and webhooks. | Possible only with a different setup (not built or tested). Check availability first. |
| C. Upload to `/public_html/test` | Shared PHP hosting | **Will not work** |
| D. Another Node host (Render, Railway, DigitalOcean…) | Point `test` at it | Works like A, outside Hostinger |

Redis and background workers aren't required. Without Redis, the API runs its jobs itself, and that mode is what all the tests used. Shared hosting supports neither, while a VPS supports both if you add them later.

**The `test` subdomain already exists on the shared hosting.** Moving it to a VPS means changing that one DNS record. That is your action in hPanel, and only once the VPS is ready; it doesn't affect `mrsmuraari.com` or `www`. Until then, the empty `/public_html/test` folder can stay as it is, or show a "coming soon" page.

**Server requirements**

| Item | Minimum |
|---|---|
| CPU / memory | 2 vCPU, 4 GB RAM (the web build needs about 2 GB; 8 GB is comfortable) |
| Disk | 20 GB, plus room for product images (the old site has 357 MB) |
| Node.js | **22 LTS** (22.12 or newer; 20.19+ also works). Set in `package.json` → `engines`. |
| MySQL | 8.0 or 8.4 |
| Other | nginx, PM2 (`npm i -g pm2`), certbot. Redis and OpenSearch are optional: without them, jobs run inside the API and search uses MySQL. |

---

## 2. Deployment manifest

All paths are relative to `D:\Mrsmuraari Node JS 10-12-2026\marketplace\`.

**Recommended method: upload the source and build on the server.** The compiled `node_modules` and the Prisma database engine on your Windows PC are built for Windows and won't run on a Linux server. So upload the source (about 2.3 MB) and run the build there.

### Category 1: Required for deployment

| Path | What it is |
|---|---|
| `package.json` | Workspace manifest: scripts and Node version |
| `package-lock.json` | Exact dependency versions (`npm ci` needs it) |
| `apps/api/package.json` | API dependencies and scripts |
| `apps/api/nest-cli.json` | API build settings |
| `apps/api/tsconfig.json` | API compiler settings |
| `apps/api/src/` (all of it) | API source code (includes `scripts/seed.ts`, `scripts/check-providers.ts`, `scripts/legacy-import.ts`) |
| `apps/api/prisma/schema.prisma` | Database schema |
| `apps/api/prisma/migrations/0_init/migration.sql` | Migration 1: all 73 base tables |
| `apps/api/prisma/migrations/20261210120000_product_import/migration.sql` | Migration 2: product import tables |
| `apps/api/prisma/migrations/migration_lock.toml` | Tells Prisma the database is MySQL |
| `apps/web/package.json` | Web app dependencies and scripts |
| `apps/web/next.config.mjs` | Web app settings |
| `apps/web/tsconfig.json` | Web compiler settings |
| `apps/web/next-env.d.ts` | Next.js type file (framework-required) |
| `apps/web/src/` (all of it) | Pages, components, styles, `app/icon.svg`, `content/refund-policy.html` |
| `apps/web/public/` | Static files folder (currently empty; Next.js expects it) |
| `infra/pm2/ecosystem.config.cjs` | Keeps the API and web app running |
| `infra/nginx/test.mrsmuraari.com.conf` | nginx site for the staging address |
| `apps/api/.env.staging.example` | Template: fill in on the server as `apps/api/.env` |
| `apps/web/.env.staging.example` | Template: fill in on the server as `apps/web/.env.production.local` |

### Category 2: Optional or environment-dependent

| Path | When |
|---|---|
| `apps/api/prisma/rollbacks/20261210120000_product_import.down.sql` | Upload it so the import tables can be removed if ever needed. It is never run automatically. |
| `docs/` | Guides (product import, this checklist, reports). Useful on the server, not needed to run. |
| Product images: old site `uploads/` (357 MB, in `public_html.zip`) | Either copy into `apps/api/storage/` after migration, or leave them on the live site and set `LEGACY_UPLOADS_BASE_URL=https://mrsmuraari.com/uploads` (no copying needed for testing). |
| `apps/api/.env.example`, `apps/web/.env.example` | Full lists of every setting, with explanations |
| `tests/`, `playwright.config.ts`, `eslint.config.mjs`, `apps/api/test/`, `apps/api/tsconfig.spec.json`, `apps/api/tsconfig.jest-esm.json` | Only to run the automated tests on the server. Not needed for the site to work. |
| Pre-built output instead of building on the server: `apps/api/dist/`, `apps/web/.next/` | Only if you can't build on the server. You still need `npm ci` and `npx prisma generate` there. Building on the server is simpler and safer. |

### Category 3: Must never be uploaded

| Path | Why |
|---|---|
| `node_modules/`, `apps/*/node_modules/` | Built for Windows; reinstalled on the server with `npm ci`. About 1 GB. |
| `apps/api/.env` | Your **development** settings and test passwords. The server gets its own. |
| `apps/web/.env.local` | Development settings |
| `.devdb/` | The private test MySQL database, its logs and the test admin password |
| `apps/api/storage/` (development copy) | Test uploads and test images from this PC |
| `apps/api/storage-private/` | Test KYC documents, payment screenshots and import files from this PC (private; the server has its own `shared/storage-private`, created by the deploy script) |
| `apps/api/dist/`, `apps/web/.next/`, `apps/web/.next-*` | Build output from this PC (rebuilt on the server) |
| `apps/web/tsconfig.tsbuildinfo` | Compiler cache |
| `tests/e2e/.results/`, `.report/`, `.screens/` | Test results and screenshots |
| `.git/` (if you create a repository later) | Version history |
| `D:\Mrsmuraari Node JS 10-12-2026\public_html.zip` | Backup of the live site, containing every live secret |
| `D:\Mrsmuraari Node JS 10-12-2026\.env` | **The live shop's production settings.** Never upload or reuse on staging. |
| Any database export of the live site | Restore only where planned (see section 4) |

`.gitignore` already excludes every item in this list, so a Git upload would leave them out automatically.

---

## 3. Settings to fill in on the server

Start from the two `.env.staging.example` templates. **Only names are listed here.** Every value must be a staging or test value, never one from the live site.

**API (`apps/api/.env`)**

| Group | Settings |
|---|---|
| Site | `NODE_ENV=production`, `APP_ENV=staging`, `PORT`, `HOST=127.0.0.1`, `WEB_URL`, `API_URL`, `STORAGE_PUBLIC_URL`, `STORAGE_DIR` (optional) |
| Database | `DATABASE_URL` (the new staging database) |
| Security | `JWT_SECRET` (64+ random characters), `APP_ENCRYPTION_KEY` (64 hex characters) |
| Razorpay | `RAZORPAY_KEY_ID` (`rzp_test_…`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `ADMIN_NOTIFY_EMAIL` |
| Google | `GOOGLE_CLIENT_ID` |
| Shipping | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION=Home-1`, `SHIPROCKET_PICKUP_PINCODE`, `SHIPPING_WEBHOOK_TOKEN`, `SHIPPING_LIVE_BOOKINGS=false`; iThink (optional, new staging credentials only): `ITHINK_ACCESS_TOKEN`, `ITHINK_SECRET_KEY`, `ITHINK_PICKUP_ADDRESS_ID`, `ITHINK_RETURN_ADDRESS_ID` |
| Old images | `LEGACY_UPLOADS_BASE_URL` |
| First admin (seed only) | `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`; remove both after the first run |
| Optional | `REDIS_URL`, `OPENSEARCH_URL`, `OPENAI_API_KEY`, `SHESCALE_API_BASE_URL`, `SHESCALE_API_KEY`, `SHESCALE_WEBHOOK_SECRET`, `CORS_ORIGINS` |
| **Must NOT be set on a server** | `RAZORPAY_API_BASE`, `SHIPROCKET_API_BASE`, `ITHINK_API_BASE`, `GOOGLE_TOKENINFO_URL` (development sandbox only; production start-up refuses them) |

**Web (`apps/web/.env.production.local`)**: `API_URL=http://127.0.0.1:4000`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_APP_ENV=staging`, `NEXT_PUBLIC_FB_PIXEL_ID` and `NEXT_PUBLIC_GOOGLE_TAG_ID` (leave empty on staging), `NEXT_PUBLIC_TRACKING_ENABLED=false`.

`NEXT_PUBLIC_…` values are fixed into the site when it is built. After changing one, rebuild the web app.

**Built-in safety switches**
- The API **refuses to start** if `RAZORPAY_KEY_ID` is a live key while `APP_ENV` isn't `production`.
- Real courier bookings are **blocked** unless `APP_ENV=production` or `SHIPPING_LIVE_BOOKINGS=true`.
- Facebook Pixel and the Google tag **don't load** unless `NEXT_PUBLIC_APP_ENV=production`, or `NEXT_PUBLIC_TRACKING_ENABLED=true` is set together with separate test IDs.

---

## 4. Database

### Fresh staging database (do this first)
1. In hPanel (or on the VPS), create an **empty** database, for example `mrsmuraari_market_staging`, with its **own** user. Don't reuse `u694130891_mrsmuraariphp` or `u694130891_affiliate`.
2. From `marketplace/apps/api` on the server: `npx prisma migrate deploy`. This applies the 3 migrations in order and creates 76 tables plus Prisma's `_prisma_migrations` history table. It only adds tables, and refuses to run if the history doesn't match.
3. `npx prisma migrate status` should report "Database schema is up to date".
4. Seed the base data: `npm run build -w apps/api`, then `SEED_ADMIN_EMAIL=… SEED_ADMIN_PASSWORD=… npm run db:seed -w apps/api`. This creates the default store, 8 staff roles, affiliate packages, shipping providers, the SheScale supplier entry and the first super admin. It is safe to run again; it never overwrites rows.
5. Add categories in Admin → Categories, or bring them in with the old-data import below.

### Importing the old PHP site's data (later, only with your approval)
This is a separate step from the fresh setup, and it never runs automatically.
1. Export the two old databases from phpMyAdmin (Export → SQL). Exporting only reads them.
2. Restore the export into a **copy** database, either on the private test MySQL on your PC or as a new database on the VPS. Never import into the live database.
3. Dry run first: `LEGACY_STORE_DATABASE_URL=mysql://…/copy_of_shop LEGACY_AFFILIATE_DATABASE_URL=mysql://…/copy_of_affiliate npm run legacy:import -w apps/api -- --dry-run`, then check the counts.
4. Run it for real only into a staging database you can recreate. It keeps the old product and order IDs.

### Undoing database changes
- **Return pickup columns only:** run `apps/api/prisma/rollbacks/20261211090000_return_pickup.down.sql`, then delete that row from `_prisma_migrations`.
- **Product import tables only:** run `apps/api/prisma/rollbacks/20261210120000_product_import.down.sql`, then delete that row from `_prisma_migrations`. Undo newer migrations first.
- **The whole staging database:** drop it and repeat the fresh setup. Staging holds only test data, so this is safe, but it still needs your approval.

---

## 5. Step-by-step staging deployment

1. **VPS:** create a Hostinger VPS (Ubuntu 24.04). Install Node.js 22, nginx, MySQL 8, PM2 and certbot.
2. **DNS (your action in hPanel, only when the VPS is ready):** change the existing `test` record to an `A` record pointing at the VPS address. Optionally remove the `test` subdomain from the shared hosting first, so the two don't conflict. The records for `mrsmuraari.com` and `www` are not touched.
3. **Upload:** copy the Category 1 files (and any Category 2 you want) to `/var/www/mrsmuraari-staging/marketplace/`, using SFTP or the VPS file manager.
4. **Settings:** copy `apps/api/.env.staging.example` → `apps/api/.env` and `apps/web/.env.staging.example` → `apps/web/.env.production.local`, then fill them in on the server.
5. **Install and build** (in `marketplace/`):
   `npm ci` → `npm run db:generate` → `npm run build`
6. **Database:** section 4, "Fresh staging database".
7. **Check the connections without charging, booking or sending anything:** `npm run check:providers -w apps/api`. Every line should be OK, or NOTE for Google.
8. **Start:** `pm2 start infra/pm2/ecosystem.config.cjs && pm2 save && pm2 startup`
9. **nginx and HTTPS:** install `infra/nginx/test.mrsmuraari.com.conf`, run `sudo nginx -t && sudo systemctl reload nginx`, then `sudo certbot --nginx -d test.mrsmuraari.com`.
10. **Webhooks:** in the Razorpay dashboard (**Test mode**), add `https://test.mrsmuraari.com/api/webhooks/razorpay` and put its secret in `RAZORPAY_WEBHOOK_SECRET`. For Shiprocket (Settings → API → Webhooks), use `https://test.mrsmuraari.com/api/webhooks/shiprocket` with `SHIPPING_WEBHOOK_TOKEN` as the "x-api-key" token (iThink: `/api/webhooks/ithink?token=…`).
11. **Google:** add `https://test.mrsmuraari.com` to the OAuth client's "Authorised JavaScript origins".
12. **Shiprocket API user:** staging uses its own API user (Shiprocket → Settings → API → Create API user), never the live site's login. Put it in `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD`, set `SHIPROCKET_PICKUP_PINCODE` to the Home-1 PIN code, keep `SHIPPING_LIVE_BOOKINGS=false`, then run `npm run check:providers -w apps/api`. It logs in, lists pickup locations (Home-1 must be found) and asks for courier rates; it books nothing. The API logs in once, reuses the token, renews it after 8 days (Shiprocket tokens last 10) and logs in again by itself if Shiprocket rejects a token early; the password and token are hidden in the courier log.

**Testing on staging**
- Sign in at `/admin`, `/vendor` and `/affiliate`.
- Place a test order with Razorpay test card `4111 1111 1111 1111`, then refund it from the admin panel.
- Check the courier rates.
- Import the product template.

Staging sends the `noindex` header, so Google won't list it. You can also turn on the password lines in the nginx file.

## 6. Rollback

| Problem | What to do |
|---|---|
| A new version of the code misbehaves | Keep the previous upload folder (for example `marketplace-previous/`), switch back to it and run `pm2 restart all` |
| The staging site must be switched off | `pm2 stop all` and disable the nginx site. The live site is unaffected. |
| Staging data is wrong | Drop and recreate the staging database (section 4), with your approval |
| Remove staging completely | Delete the `staging` DNS record in hPanel and cancel or wipe the VPS. mrsmuraari.com was never changed. |

Throughout all of this, the live PHP site, its files and its databases stay untouched.
