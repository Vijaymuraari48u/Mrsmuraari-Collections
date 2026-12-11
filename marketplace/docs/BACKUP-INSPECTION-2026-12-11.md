# Old website backup: read-only inspection, 11 December 2026

**Inspected:** `D:\Mrsmuraari Node JS 10-12-2026\public_html.zip` (1.53 GB, 50,891 files) and `D:\Mrsmuraari Node JS 10-12-2026\.env`.

**How it was inspected:**
- The ZIP was listed in place.
- A few config files and two nested ZIPs were extracted into a temporary folder outside the project, read, and then deleted.
- Neither file was changed.
- No database was connected to.
- No credential was copied into the new platform.

Below, passwords, keys and tokens are shown only as "set" or "empty". Host names, database names and user names are shown because they aren't secrets on their own.

## 1. What the backup contains

| Part of the ZIP | Files | What it is |
|---|---|---|
| `app/`, `public/`, `writable/`, `vendor/` | ~7,800 | The current CodeIgniter 4 shop |
| `old_code_12_10_2026/` | 24,004 | Older copies of the shop, including a 154 MB `code.zip` |
| `affiliate/` | 14,315 | The affiliate site (affiliate.mrsmuraari.com), with several old copies (`old5`, `old4`, …) |
| `automation/` | 70 | The automation / BI site (automation.mrsmuraari.com) |
| `uploads/` | 4,479 (357 MB) | Product and marketing images |
| `sql/`, `affiliate/sql/`, `backups/` | ~90 | Schema change scripts (CREATE/ALTER), each a few KB |
| `writable/session/` | 8,462 | **Saved visitor sessions (may contain personal data)** |
| `https:/srv1640-files.hstgr.io/…` | 18 | Copies from Hostinger's file manager, saved by mistake |

**The backup has no database export.** I searched the whole ZIP and both nested ZIPs (`code.zip`, `sqlll.zip`) for `.sql`, `.sql.gz` and dump files. Every SQL file found creates or changes tables (the largest is 15 KB). None contains products, customers or orders. So the backup contains website source code and images, not the database.

## 2. Database connection settings

| Setting | Main shop (`D:\…\.env`) | Main shop (`app/Config/Database.php` in ZIP) | Affiliate site (`affiliate/.env`) |
|---|---|---|---|
| Host | `localhost` | `localhost` | `localhost` (both its databases) |
| Database | `u694130891_mrsmuraariphp` | `u694130891_mrsmuraariphp` | `u694130891_affiliate`, plus the shop DB as a second connection |
| User | `u694130891_mrsmuraariphp` | same | `u694130891_affiliate`, plus the shop user |
| Password | set | **set, written directly in the PHP file** | set |
| Port / driver | 3306 / MySQLi | MySQLi | 3306 / MySQLi |

The automation site (`automation/.env`) connects to the same shop database with its own password. `localhost` means these databases are only reachable from inside the Hostinger account.

## 3. Payment, email, Google and courier settings found

| Item | Where | Status |
|---|---|---|
| Razorpay | `affiliate/.env` (`razorpay.keyId`, `razorpay.keySecret`) | set, **LIVE** key |
| RazorpayX (affiliate payouts) | `affiliate/.env` (`razorpayx.*`, 4 values) | set, **TEST** key |
| Razorpay webhook secret | `affiliate/.env` (RazorpayX only) | set |
| SMTP (files) | `affiliate/.env`, `automation/.env`, `public_html/.env` | `smtp.hostinger.com`, port **465, SSL**, user `admin@mrsmuraari.com`; password set (one copy empty) |
| SMTP (main shop admin panel) | `settings` database table (`smtp_host`, `smtp_port`, `smtp_crypto`, `smtp_user`, `smtp_pass`, `smtp_sender_name`) | Not in the backup. Your screenshots show **Gmail, 587, TLS** |
| Google sign-in | `settings` table (`google_client_id`) | Not in the backup |
| Shiprocket | `settings` table (`shiprocket_email`, `shiprocket_password`, `shiprocket_token`, `shiprocket_pickup_locations`, …) | Not in the backup. Screenshots show a valid token and pickup "Home-1" |
| Facebook Pixel / Google tag | `settings` table (`fb_pixel_id`, `google_tag_id`) | Not in the backup |
| Google Sheets service account | `automation/.env` (`GOOGLE_SERVICE_ACCOUNT_FILE`) | a file path is set |
| OpenAI | `D:\…\.env` (`OPENAI_API_KEY`) | set (production key) |
| WhatsApp Cloud API | `D:\…\.env` (3 values) | set |

**Two different email setups are in use.** The files use Hostinger mail (port 465, SSL), while the shop's admin settings use Gmail (port 587, TLS). Decide which one the new platform should send from. The new platform supports both: port 465 uses SSL, and port 587 forces TLS (STARTTLS).

## 4. The separate `.env` file

`D:\Mrsmuraari Node JS 10-12-2026\.env` is the **live shop's production configuration** (`CI_ENVIRONMENT=production`, `app.baseURL=https://mrsmuraari.com/`). Besides the database login above, it has an OpenAI key and three WhatsApp values. `AFFILIATE_DB_DATABASE` is empty. None of these were copied into the new platform.

## 5. Security notes on the backup itself

1. **The live database password is written directly in `app/Config/Database.php`,** not only in `.env`. Anyone who gets the source code gets the password. On the live site it should come from `.env` only.
2. **8,462 saved sessions** in `writable/session/` may contain customers' signed-in data, plus 228 log files.
3. **The ZIP contains every live secret:** database passwords, the live Razorpay key, OpenAI, WhatsApp and SMTP. Keep it out of GitHub, cloud drives and shared folders. It is correctly outside the `marketplace` folder, so it would not be included in a Git repository there.
4. **Old copies of the sites** (`old_code_*`, `affiliate/old5`, `old4`) each contain their own `.env` and admin credential files.

## 6. Can the old database be moved to the new platform?

Yes. The migration tool exists (`npm run legacy:import -w apps/api`) and was dry-run tested on sample data. **The real data isn't in this backup**, though, so a real dry run needs a database export.

**Table coverage.** From the schema files in the backup, the old shop has 54 known tables:

| Coverage | Tables |
|---|---|
| Migrated | users, addresses, admins, categories, products, product_variants, product_attribute_options, orders, order_items/order_lines, order_history, coupons and coupon usage, reviews and review images, wishlists, blogs, announcements, contact inquiries, pincodes, shipping shipments and tracking events, settings, SheScale product map |
| Migrated (affiliate database) | affiliates, commissions, wallet entries, withdrawals, package requests, affiliate announcements |
| Not migrated (logs and caches, not needed) | `ai_*`, `login_attempts`, `login_codes`, `*_logs`, `gateway_webhook_events`, `shiprocket_serviceability_cache`, `shipping_rate_quotes`, `shescale_sync_history` |

**Compatibility points that are already handled:**
- **Passwords:** customer passwords made by PHP (`$2y$`) work in the new platform and are upgraded at first sign-in.
- **Prices:** old `price` is the MRP and old `offer_price` is the selling price.
- **IDs:** existing product and order IDs are kept.
- **Images:** old image names are served from `LEGACY_UPLOADS_BASE_URL` until the images are copied.

**Still to check with the real export:**
1. Tables created by the original installer (`affiliates`, `payments`) aren't described in the backup's schema files, so their columns can only be confirmed from the export.
2. Shiprocket order fields were added to `orders` by a later migration, and the export will show whether every row has them.
3. Images: 357 MB in `uploads/` need copying to the new platform's storage, or can stay served from the old site during testing.

**What I need for a dry run:** a phpMyAdmin or `mysqldump` export of `u694130891_mrsmuraariphp` and `u694130891_affiliate`. I'd restore it only on the private test MySQL (127.0.0.1:3307) and never connect to the live server.

## 7. Configuration: available, missing, needs new staging credentials

| Item | In the backup? | For the new staging site |
|---|---|---|
| Database | Live DB login found | **New:** create a separate staging database and user. Never point staging at the live DB. |
| Razorpay | LIVE key found | **New:** Razorpay TEST key ID, secret and a test-mode webhook secret. The new platform refuses to start with a live key while `APP_ENV` isn't `production`. |
| SMTP | Hostinger (465/SSL) in files; Gmail (587/TLS) in admin settings | **New:** a staging mailbox, or a new Google App password that can be revoked on its own. Gmail needs an App password. |
| Google sign-in | In the live `settings` table (not in backup) | **New or updated:** add `https://test.mrsmuraari.com` to the client's "Authorised JavaScript origins", or create a staging client. |
| Shiprocket | In the live `settings` table (not in backup) | **New:** a separate Shiprocket API user. Bookings stay blocked on staging; only login, pickup list, rates and tracking run. Pickup name `Home-1`. |
| Facebook Pixel / Google tag | In the live `settings` table | Leave empty on staging, or create separate test IDs. The live IDs go on the live site only. |
| OpenAI | Live key in `.env` | Optional: a separate, budget-limited key for staging. |
| WhatsApp, RazorpayX, Google Sheets | Present | Not used by the new platform yet. |
| Old data | **Missing** | A database export (see section 6). |
| Product images | Present (357 MB) | Copy to staging storage, or serve from the live site during testing. |

To check every new credential without charging, booking or sending anything, use the `check:providers` script described in `docs/DEPLOYMENT-STAGING.md`.
