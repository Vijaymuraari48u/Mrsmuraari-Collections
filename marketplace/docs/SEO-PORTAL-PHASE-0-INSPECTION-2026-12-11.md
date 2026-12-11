# MRSMURAARI_SEO_PORTAL_PHASE_0_INSPECTION_REPORT

**Date:** 11 December 2026. **Method:** read-only.

**Checks used:**
- public HTTPS checks of `seo.mrsmuraari.com` and `mrsmuraari.com` (headers and certificates only);
- the local copy of the old store's code in `D:\Mrsmuraari Node JS 10-12-2026`;
- the owner's hPanel screenshots from 11 December;
- Hostinger's published documentation, read on 11 December.

**Nothing was changed:** no files, settings, databases, DNS or deployments. No database was connected to. No secrets or customer data appear in this report.

**Not available:** hPanel can't be viewed directly. The Hostinger plugin is installed but wasn't active during the inspection. So any account detail not visible in the screenshots is marked **Not verified**.

**Status labels:**
- ✅ Verified
- ❔ Not verified
- ⛔ Not available
- 🔒 Requires approval

---

## 1. Executive summary

- **The plan can probably host the portal as one Node.js app,** but it has never been proven on this account. The one Node.js app deployed so far (the new marketplace's staging site) **has not run yet**: it currently returns 403.
- **`seo.mrsmuraari.com` is ready to be used:** it's its own website in hPanel, with valid HTTPS, showing only Hostinger's "Coming soon" placeholder.
- **The main constraint is shared capacity.** The Business plan is already at **72% resource usage**. It serves the live store and 14 other sites, and the marketplace staging apps are being added. The portal must be lightweight. Heavy crawling or headless browsers are not suitable on this plan.
- **Recommended setup:** **one** Node.js app. Express serves the API and the built React files. It uses its own MySQL database, crawls with plain HTTP requests rather than a headless browser, and gets data from the store only through a new restricted API.
- **Two decisions before Phase 1:**
  - which store the portal reads from: the current PHP store, or the new marketplace once it replaces it;
  - whether the plan has room for another Node.js app (§11).

## 2. Hosting environment

| Item | Finding | Status |
|---|---|---|
| Plan | **Business Web Hosting**, expires 2027-08-21 (screenshot) | ✅ |
| Node.js web apps | Supported. One already exists (`artful-aquamarine-llama-33.hostingersite.com`). Hostinger documents up to **5** Node.js apps on Business. | ✅ supported; ❔ how many slots remain |
| VPS | No VPS visible in the screenshots | ❔ (none seen) |
| Node.js versions | **24.x** used by the existing app's last deployment; **20.x** offered in the settings dropdown | ✅ 20.x, 24.x; ❔ full list (22.x?) |
| npm | Offered as the package manager | ✅ |
| yarn / pnpm | Dropdown options not seen | ❔ |
| Deployment method | **GitHub import with auto-deployment** (repository, branch, root directory, build command, entry file, environment variables). The Hostinger plugin also offers archive upload plus build. | ✅ |
| SSH | Listed under "Access: FTP · SSH · IP" on a site dashboard | ✅ listed; ❔ enabled / login details |
| CPU / RAM | Hostinger documentation: **2 CPU cores, 3 GB RAM**, shared by every site on the plan | ❔ in this account |
| Storage | Not seen | ❔ |
| Process limit | Hostinger documentation: **120 processes**, shared with the live store | ❔ in this account |
| Request timeout | Hostinger documentation: **120 seconds** per request | ❔ in this account |
| Cron jobs | Business plans normally include cron; not seen | ❔ |
| Long-running workers | Hostinger documentation: one standard Node.js process per app, with no Docker, Redis or custom ports. Whether idle apps are paused is unknown. | ❔ |
| Current load | **72% resource usage**, 15 websites on the plan | ✅ |

## 3. Subdomain status: `seo.mrsmuraari.com`

| Item | Finding | Status |
|---|---|---|
| Status | Online, HTTP 200, page title "Coming soon" | ✅ |
| Independent website | Listed in hPanel as its **own PHP/HTML website**, created about 3 days before the inspection | ✅ |
| Content | Hostinger's placeholder only, the same page as `D:\…\seo\default.php`. HTTP redirects to HTTPS (301). | ✅ |
| Application directory | Not visible from outside | ❔ |
| Separate from the store's `public_html` | Being a separate hPanel website suggests its own folder | ❔ (needs SSH or File Manager) |
| SSL / HTTPS | Valid **Let's Encrypt** certificate for `seo.mrsmuraari.com`, expires **7 March 2027**. The browser trusts it. | ✅ |
| Server | Hostinger CDN (`hcdn`), PHP 8.5.13 | ✅ |
| Becoming a Node.js app | It's a PHP site now. It must be replaced by, or reattached to, a Node.js app. | 🔒 |

## 4. Node.js and React compatibility

| Item | Assessment | Status |
|---|---|---|
| React + Vite | Builds to static files, so it needs no server of its own. Express can serve them, which saves an app slot and processes. | ✅ compatible; ❔ build memory on this plan |
| Build on Hostinger | The marketplace's build hasn't run successfully there yet, so building on this plan is **unproven** | ❔ |
| SEO crawling | Plain HTTP crawling (fetch plus HTML parsing) fits. **Headless Chrome (Puppeteer/Playwright) probably won't run** on shared hosting, and would strain memory. | ❔ headless; recommend HTTP only |
| Long audits | Must run in the background, because of the 120-second request limit (§2) | ✅ design requirement |

## 5. Backend compatibility

| Integration | Assessment | Status |
|---|---|---|
| Express + MySQL | Standard, and it fits the plan | ✅ compatible |
| Secure authentication | Done in the app: hashed passwords, httpOnly cookies, TOTP two-factor and roles | ✅ feasible |
| Google Search Console, GA4 Data API, Merchant Center (Merchant API) | Outgoing HTTPS plus Google OAuth. Redirect URIs need HTTPS on `seo.…`, which exists. | ✅ feasible; ❔ outgoing access from hosting |
| Meta Pixel + Conversions API | The Pixel runs in visitors' browsers on the store. The Conversions API is server-to-server HTTPS. | ✅ feasible |
| Pinterest, Reddit APIs | OAuth plus HTTPS. Each needs an approved developer app. | ✅ feasible; ❔ account approval |
| AI SEO recommendations | Outgoing calls to an AI API. Needs **its own** key with a budget limit, never the live store's key. | ✅ feasible |
| Scheduled jobs and reports | In-process scheduler (node-cron). If idle apps are paused, Hostinger cron pinging an endpoint can keep it awake. | ❔ idle behaviour |
| Store data access | The store already has `sitemap.xml`, `google-feed.xml` and `pinterest-rss.xml` (public), plus an internal `api/bi/v1` API (KPIs, sales, product analytics) | ✅ in code |

## 6. Database readiness

| Item | Finding | Status |
|---|---|---|
| Can a separate database and user be created? | hPanel has a **Databases** section, and the plan already holds several prefixed databases (`u694130891_…`) | ✅ section exists; ❔ remaining database quota |
| Creating it | Not done | 🔒 |
| Store's database driver | CodeIgniter **MySQLi**, host `localhost` (from config) | ✅ |
| Database engine (MySQL or MariaDB) and version | Not visible without connecting | ❔ |
| Remote access | Store databases use `localhost`, so they're reachable only inside the account | ✅ |
| Production records | Not accessed | ✅ none touched |

## 7. Security assessment

| Item | Finding | Status |
|---|---|---|
| SSL | Valid on `seo.…` and `mrsmuraari.com` (Let's Encrypt; until Mar 2027 and Jan 2027) | ✅ |
| HTTPS redirect | `http://seo.…` redirects to HTTPS (301) | ✅ |
| Security headers on `seo.…` | Only `upgrade-insecure-requests`. No HSTS, frame or content-type headers. Express can add them. | ✅ observed |
| Environment variables | Node.js apps have an Environment variables screen | ✅ |
| Credential storage | In the app's environment variables, never in Git. Stored platform credentials (Google, Meta) encrypted in the database. | ✅ design |
| Separate app permissions | All sites run under one hosting user (`u694130891`), so apps are **not** isolated from each other at file level | ❔ / risk |
| Database restrictions | A separate user granted only the portal database | ✅ feasible; 🔒 to create |
| Backups | "Backups: Daily" shown for a site on this plan | ✅ daily site backups; ❔ database backups and how long they're kept |
| MFA / roles | Not built into hosting for app users, so the app provides them (TOTP, admin/editor/viewer) | ✅ feasible |
| API security | Portal-to-store calls: HTTPS, a per-client key, read-only endpoints, rate limits, IP checks if possible | ✅ feasible |
| **Store BI API key** | `api/bi/v1` accepts a key from `.env`, else the settings table, **else a default key written in the source code**. If neither of the first two is set, anyone who has the code can read sales and customer data. | ✅ found in code; **fix recommended** |
| **Failed Node.js builds expose files** | When the marketplace app failed to build, Hostinger served its **source files publicly**. Without a successful build, a portal app would expose its code the same way. | ✅ observed 11 Dec |

## 8. Hosting resource assessment

- **Already at 72%** of the plan's resources, before any Node.js app runs.
- **Planned on the same plan:**
  - the live store;
  - 14 other sites;
  - the marketplace staging website and API (2 Node.js apps);
  - the portal (1 more).
- **Shared limits** (documented, ❔ in this account): 120 processes and 3 GB RAM across all of it. A Node.js app typically uses 10–20 threads and 100–300 MB. Builds briefly need 1–2 GB.
- **Conclusion:** one small portal app is plausible. It's only safe if:
  - builds happen one at a time;
  - crawling is limited, for example a few pages per second at most;
  - live-store resource use is watched.

  A VPS remains the safer home if usage grows.

## 9. Recommended architecture

- **`seo.mrsmuraari.com` → one Node.js app:**
  - Express serves `/api/*` and the built React (Vite) files.
  - It's built on Hostinger from GitHub, or prebuilt to reduce memory.
- **Database:** its own MySQL database and user, never the store's.
- **Store data:** read-only, through a **new restricted HTTPS API** on the store with its own key. Until then, use the public `sitemap.xml` and `google-feed.xml`.
- **Background work:** an in-process job queue stored in MySQL, plus a scheduler. Hostinger cron can serve as a wake-up if needed.
- **The store stays the source of truth.** The portal stores only its own data: audits, reports, keyword data and platform connections.

## 10. Technical limitations

1. **120-second request limit:** every audit and report has to run in the background.
2. **No Redis, Docker or custom ports,** so queues must use MySQL.
3. **No headless browser** to be relied on. JavaScript-rendered pages can't be checked exactly the way Google renders them.
4. **Shared CPU and memory** with the live store.
5. **Idle-app behaviour is unknown.** Scheduled jobs may need an external wake-up.
6. **Building on Hostinger is unproven** for this account.

## 11. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Resource exhaustion (72% already) | **Live store slowdown or 503 errors** | Lightweight app, limited crawling, monitoring, VPS fallback |
| Node.js app slots (5 max, 1 used, 1 more planned) | Can't add the portal | Count slots in hPanel; one app for frontend and backend |
| Failed build exposes source | Code leak | Verify each deploy; never commit secrets |
| Store BI API default key | Data exposure | Make sure `BI_API_KEY` is set on the live store; remove the default in code (🔒, it's a live-site change) |
| Which store is the source of truth | Rework if the marketplace replaces the PHP store | Build the portal's store connector as a replaceable module |
| Platform API approvals (Meta, Pinterest, Reddit, Google) | Delays | Apply early; use test accounts |
| Crawling the live store | Extra load | Rate limits, off-peak schedules, respect `robots.txt` |

## 12. Phase 1 implementation checklist (all 🔒, needing approval)

1. **Confirm the account details:**
   - Node.js app slots;
   - Node versions (22.x?);
   - SSH access;
   - cron;
   - storage;
   - database quota.

   This can be done with the Hostinger plugin.
2. **Decide the store data source:** the PHP store now, the marketplace later, or both.
3. **Create the portal's database and user,** with access to that database only.
4. **Repository layout:** a new folder in the repository (or a separate repository) with `server/` (Express) and `client/` (React + Vite), a `.env.example` holding placeholders only, and CI checks.
5. **Core features:**
   - authentication with TOTP two-factor and roles;
   - audit logging;
   - security headers;
   - rate limits.
6. **First pass of the portal's main feature,** the HTTP crawler and SEO audit, built on the store's sitemap and feed.
7. **Prove deployment** on a temporary Hostinger address: builds, starts, no source exposure, resource usage checked. Only then connect `seo.mrsmuraari.com`.
8. **Store API:** design the restricted read-only API, and fix the BI default key on the store (it's a live-site change).
9. **Integrations, one at a time:** Search Console → GA4 → Merchant Center → Meta Conversions API → Pinterest → Reddit → AI recommendations.
10. **Scheduled reports,** and checking that they run while the app is idle.

---

**Phase 0 stops here.** Phase 1 starts only with the website owner's explicit approval.
