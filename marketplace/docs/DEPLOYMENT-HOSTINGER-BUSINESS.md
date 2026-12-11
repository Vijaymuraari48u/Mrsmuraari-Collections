# Staging on the Hostinger Business plan (Node.js apps from GitHub)

**Who this is for:** whoever sets up staging in hPanel.
**Result:** the new platform running at `https://test.mrsmuraari.com`, with its API at `https://api-test.mrsmuraari.com`.
**Not affected:** the live PHP site at `mrsmuraari.com`, its folders and its databases. Never edit those while following this guide.

The VPS route is described in `DEPLOYMENT-STAGING.md`. This guide replaces it for the Business plan.

---

## 1. What gets deployed

The repository holds **two** Node.js programs, so Hostinger needs **two Node.js apps**:

| App | What it is | Address |
|---|---|---|
| **Website** | One Next.js app containing the shop, the admin portal (`/admin`), the seller/supplier portal (`/vendor`) and the affiliate portal (`/affiliate`) | `test.mrsmuraari.com` |
| **API** | The NestJS backend: database, payments, couriers, emails, background jobs | `api-test.mrsmuraari.com` |

**How they talk:**
- Visitors' browsers only ever talk to the **website**.
- The website's server forwards `/api/...` and `/media/...` to the API, so sign-in cookies stay on one domain.
- Payment and courier webhooks go straight to the API.

**Not needed:** Redis, OpenSearch or a separate worker. Background jobs run inside the API, and search uses MySQL.

**Shared limits:** both apps share the plan's memory and its 120-process limit with the live shop. During the trial, check the live site's resource usage in hPanel (§9).

---

## 2. Before you start

You need:
1. **GitHub access:** the GitHub repository `Mrsmuraari-Collections` connected to hPanel.
2. **Test credentials, never the live site's:**
   - Razorpay **test** keys (`rzp_test_…`);
   - a Shiprocket **API user**;
   - **new** iThink credentials;
   - a Google Client ID;
   - a staging mailbox or a separate Gmail App password.
3. **About 30 minutes.**

**Generating the two secrets.** Run this twice on any computer with Node.js, and use one output for each secret:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Each output is 64 characters and fits both `JWT_SECRET` and `APP_ENCRYPTION_KEY`. Keep them in a password manager. **If `APP_ENCRYPTION_KEY` is lost or changed later, the courier and payment settings saved in the admin panel can no longer be read.**

---

## 3. Create the staging database

1. In hPanel, go to **Databases → MySQL Databases**.
2. Create a database and a user, for example `u694130891_mmstage`. hPanel adds the account prefix itself.
3. Write down the database name, the username and the password.
4. Build the connection string from them:

```
mysql://USERNAME:PASSWORD@localhost:3306/DATABASE?connection_limit=5
```

**Special characters:** if the password contains `@ : / ? # %` or spaces, write them encoded: `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`, `%` → `%25`. A password made only of letters and digits avoids this.

**Leave the database empty.** The first API deploy creates the tables (§6).

---

## 4. Free up `test.mrsmuraari.com` for the website

At the moment `test.mrsmuraari.com` is an ordinary PHP subdomain (folder `/public_html/test`) showing a "Coming soon" page. **While it stays that way, the Node.js app can't use the address.** This is the most common cause of a 403 or of seeing the wrong page.

1. In hPanel, open **Domains → Subdomains** for mrsmuraari.com.
2. **Delete only the `test` subdomain.** Do not touch `mrsmuraari.com` or `www`. Its folder holds only the "Coming soon" page; keep a copy if you want it.
3. Don't create `api-test` as a subdomain here either. Both names are added from the Node.js app screens in §5–§6.

DNS changes can take a few minutes to an hour.

---

## 5. App 1: the website

In hPanel, go to **Websites → Add website → Node.js app → Import from GitHub**, choose the repository and the `main` branch, and enter:

| Field | Value |
|---|---|
| Domain | `test.mrsmuraari.com` |
| Framework preset | Other |
| Runtime | Node.js |
| Node version | **22.x** (20.x only if it is 20.19 or newer) |
| Root directory | `marketplace` |
| Build command | `npm run build:web` |
| Package manager | npm |
| Output directory | `apps/web/.next` |
| Entry file | `apps/web/server.js` |

**Environment variables:** add these **before the first build**. Next.js copies the `NEXT_PUBLIC_…` values into the pages when it builds, so changing them later needs a rebuild.

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MM_SERVER_BUILD` | `1` (skips the build's own lint/type-check, which need more memory than the plan has; GitHub CI runs them instead) |
| `API_URL` | `https://api-test.mrsmuraari.com` |
| `NEXT_PUBLIC_SITE_URL` | `https://test.mrsmuraari.com` |
| `NEXT_PUBLIC_APP_ENV` | `staging` |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | your Google Client ID (not a secret) |
| `NEXT_PUBLIC_TRACKING_ENABLED` | `false` |
| `NEXT_PUBLIC_FB_PIXEL_ID` | leave empty, or a **separate test** Pixel ID |
| `NEXT_PUBLIC_GOOGLE_TAG_ID` | leave empty, or a **separate test** Google tag ID |

**Tracking IDs:** the live Pixel and Google tag IDs are refused on staging by the code, even if entered.

---

## 6. App 2: the API

Add a second Node.js app the same way:

| Field | Value |
|---|---|
| Domain | `api-test.mrsmuraari.com` |
| Framework preset | Other |
| Runtime | Node.js |
| Node version | 22.x |
| Root directory | `marketplace` |
| Build command, **first deploy only** | `npm run build:api && npm run db:deploy && npm run db:seed -w apps/api` |
| Build command, afterwards | `npm run build:api && npm run db:deploy` |
| Package manager | npm |
| Output directory | `apps/api/dist` |
| Entry file | `apps/api/dist/main.js` |

**What each part of the build command does:**
- `db:deploy` creates or updates the tables. It only ever applies new migrations, so it is safe on every deploy.
- `db:seed` adds the base data: staff roles, affiliate packages, shipping providers and the first admin. It never overwrites anything, but it's only needed once.

**Environment variables.** The API **refuses to start** without the five marked ★, and says which one is missing in its log.

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_ENV` | `staging` (this is what blocks live payment keys and real courier bookings) |
| `WEB_URL` ★ | `https://test.mrsmuraari.com` |
| `API_URL` | `https://api-test.mrsmuraari.com` |
| `STORAGE_PUBLIC_URL` ★ | `https://test.mrsmuraari.com/media` |
| `STORAGE_DIR` | a folder **outside** the app, e.g. `/home/u694130891/mm-staging/storage` (§7) |
| `STORAGE_PRIVATE_DIR` | e.g. `/home/u694130891/mm-staging/storage-private`; must not be inside `STORAGE_DIR` |
| `DATABASE_URL` ★ | the connection string from §3 |
| `JWT_SECRET` ★ | first generated secret (§2) |
| `APP_ENCRYPTION_KEY` ★ | second generated secret (§2) |
| `SEED_ADMIN_EMAIL` | first admin's email, **first deploy only** |
| `SEED_ADMIN_PASSWORD` | at least 8 characters, **first deploy only**; delete both seed variables afterwards |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay **test** keys |
| `RAZORPAY_WEBHOOK_SECRET` | from the Razorpay test-mode webhook (§8) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | e.g. `smtp.gmail.com`, `587`, the mailbox, an App password |
| `MAIL_FROM` | e.g. `"MrsMuraariCollections (staging) <address@…>"` |
| `ADMIN_NOTIFY_EMAIL` | where admin alerts go |
| `GOOGLE_CLIENT_ID` | same value as the website's `NEXT_PUBLIC_GOOGLE_CLIENT_ID` |
| `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` | the Shiprocket **API user** |
| `SHIPROCKET_PICKUP_LOCATION` / `SHIPROCKET_PICKUP_PINCODE` | as named in Shiprocket |
| `ITHINK_ACCESS_TOKEN` / `ITHINK_SECRET_KEY` | **new** iThink credentials |
| `ITHINK_PICKUP_ADDRESS_ID` / `ITHINK_RETURN_ADDRESS_ID` | from the iThink panel → Warehouses |
| `SHIPPING_WEBHOOK_TOKEN` | another generated secret (§2), used in the courier webhook URLs |
| `SHIPPING_LIVE_BOOKINGS` | `false` (never `true` on staging) |

**Optional, leave unset:** `REDIS_URL`, `OPENSEARCH_URL`, `OPENAI_API_KEY` (AI assistant), `LEGACY_UPLOADS_URL`, `CORS_ORIGINS`.

**Deploy order:** deploy the **API first**, then the website. Once the first API deploy has succeeded, delete the two `SEED_ADMIN_…` variables and switch to the shorter build command.

---

## 7. Upload folders

Uploads (product images, KYC documents, payment proofs) must live **outside** the app's folder, or every redeploy deletes them. If the folders don't exist, the API creates them on first use.

**Checking the path:** the paths in §6 assume the account's home folder is `/home/u694130891`. To check, open **Advanced → SSH Access** in hPanel, connect, and run `pwd`. **Never point these folders inside `public_html`:** `storage-private` holds KYC documents and must not be reachable from the web.

---

## 8. Webhooks (after both apps are up)

| Service | Webhook URL | Notes |
|---|---|---|
| Razorpay (Test mode → Webhooks) | `https://api-test.mrsmuraari.com/api/webhooks/razorpay` | Events: `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`. Copy the secret into `RAZORPAY_WEBHOOK_SECRET`. |
| Shiprocket | `https://api-test.mrsmuraari.com/api/webhooks/shiprocket?token=SHIPPING_WEBHOOK_TOKEN` | Replace the placeholder with the real token |
| iThink | `https://api-test.mrsmuraari.com/api/webhooks/ithink?token=SHIPPING_WEBHOOK_TOKEN` | Same |

**Google sign-in:** in Google Cloud → Credentials → your OAuth client, add `https://test.mrsmuraari.com` under **Authorised JavaScript origins**. No redirect URI is needed.

---

## 9. Check it works

| Open | Expected |
|---|---|
| `https://api-test.mrsmuraari.com/health` | `{"ok":true,"time":"…"}` |
| `https://test.mrsmuraari.com/` | The shop, in purple and yellow |
| `https://test.mrsmuraari.com/admin/login` | Admin sign-in; sign in with the `SEED_ADMIN_…` account |
| `https://test.mrsmuraari.com/vendor/login` and `/affiliate/login` | Seller and affiliate sign-in |
| `https://test.mrsmuraari.com/sitemap.xml` | An XML sitemap (proves the website reaches the API and the database) |

**Watch the live site for the first day:**
- In hPanel, check the plan's resource usage (processes, memory, CPU).
- Open `mrsmuraari.com` a few times.
- **If usage climbs close to the limits, or the live shop slows down, stop both staging apps in hPanel.** Stopping them doesn't touch the live site.

---

## 10. Troubleshooting

| What you see | Most likely cause | Fix |
|---|---|---|
| **403 Forbidden** | **Either** the address still points at a PHP folder (§4), **or** the app didn't start, so the server falls back to the folder and refuses to list it | Check the app's **runtime log** in hPanel. A PHP page or `X-Powered-By: PHP` means §4 wasn't done. |
| "Coming soon" page on `test.mrsmuraari.com` | The PHP subdomain still exists | §4 |
| API log: `Refusing to start in production. Missing/invalid: …` | An environment variable from §6 is missing or wrong | Add the variable it names, redeploy |
| API log: `P1000` or `P1001` | Wrong database user/password, or wrong host | Check `DATABASE_URL`; host `localhost`; encode special characters (§3) |
| Build log: `nest: not found` or `prisma: not found` | Hostinger skipped development packages during install | Tell Claude; the build tools need moving to normal dependencies |
| Build log: `JavaScript heap out of memory` | The build used more memory than the plan allows | Confirm `MM_SERVER_BUILD=1` on the website app; retry once |
| Website loads but every product list is empty | The website can't reach the API | Check the website's `API_URL`, and that `api-test…/health` answers |
| 502 / 503 | The app crashed, or the plan's process limit was hit | Runtime log; resource usage page; stop the apps if the live site is affected |
| API answers on `/health` but webhooks return 401 | Wrong `RAZORPAY_WEBHOOK_SECRET` or `SHIPPING_WEBHOOK_TOKEN` | Copy the values again |
| Admin sign-in: "Invalid email or password", "Too many failed attempts" or "Account temporarily locked" | The admin was never created (no `db:seed`), the email differs from `SEED_ADMIN_EMAIL`, or the password is wrong | Use **Admin access recovery** below |

### Admin access recovery

Passwords are stored one-way, so a lost one can't be read back; set a new one instead. On the **API app**:

1. Add two environment variables: `ADMIN_ACCESS_EMAIL` (the admin's email) and `ADMIN_ACCESS_PASSWORD` (the new password, 8+ characters).
2. For **one** deploy, add ` && npm run admin:access -w apps/api` to the end of the current build command (for example `npm run build:api:hostinger && npm run admin:access -w apps/api`) and redeploy. The build log shows `admin-access: created super admin …` or `admin-access: password reset and account unlocked for …`.
3. Sign in, then **delete both variables** and remove ` && npm run admin:access -w apps/api` from the build command again.

The script creates the admin as a super admin if that email has no account; otherwise it sets the new password, re-activates the account and clears its lock. It does nothing when either variable is missing, and never prints the password.

**If you ask Claude for help, send:**
- the address;
- which app it is;
- the last 50 lines of its build log and its runtime log.

**Check pasted logs for passwords first.** The app itself never prints secrets.

---

## 11. Undoing it

- **To stop staging:** stop or delete the two Node.js apps in hPanel.
- **The staging database:** delete it in **Databases**.
- **The live site:** unaffected throughout. Nothing in this guide changes `mrsmuraari.com`, `public_html` or the live databases.
