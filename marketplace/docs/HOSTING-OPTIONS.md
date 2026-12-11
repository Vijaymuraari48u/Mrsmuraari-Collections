# Hosting options for the new platform (11 December 2026)

Your current plan: **Hostinger Business**. 3 GB RAM, 2 CPU cores and a 120-process limit, shared with the live PHP site.
Nothing has been bought, changed or deployed.

## 1. What the project actually needs (checked in the code)

| Question | Finding |
|---|---|
| **Redis** | **Optional, only configured.** Used in one place (`common/infra/jobs.service.ts`), and only when `REDIS_URL` is set. Without it, background jobs run inside the API process. Every test ran in that mode. |
| **BullMQ worker** | **Not required.** 14 job types (emails, product imports, search indexing, supplier sync) and 7 repeating tasks (unpaid-order expiry every 10 min, affiliate wallet release hourly, seller payout eligibility hourly, shipment tracking every 2 h, supplier sync every 6 h and tracking every 3 h, import recovery every minute) all run in the API without Redis. The trade-off: no automatic retry after a crash. Interrupted imports do resume on their own (tested). |
| **Socket.IO** | **Not required.** The API can send live events, but no screen listens to them. The admin, seller and affiliate panels check for updates every few seconds instead. |
| **OpenSearch** | **Implemented but optional.** Indexing and search code exist and indexing was tested. Without `OPENSEARCH_URL`, search uses MySQL (keyword match on name, tags and description), which is the mode used in all tests. For 10,000–30,000 products that is fast enough. |
| **Programs to run** | **Two:** the website (Next.js) and the API (NestJS). |
| **Memory measured** | API about **130 MB**; website about **180 MB** in development (production is usually lower). Plan for about 0.5 GB for both, plus about 1.5–2 GB during a website build. |
| **Database** | MySQL 8 (MariaDB should work: the schema uses `utf8mb4_unicode_ci` and JSON columns, both of which MariaDB supports. Untested on MariaDB.) |

## 2. Can the Business plan run Next.js and NestJS as separate apps?

According to Hostinger's documentation, **Business allows up to 5 Node.js websites**, so the website and the API could each be one app, for example on `test.mrsmuraari.com` and `api-test.mrsmuraari.com`. The same documentation lists limits that matter here:

- **Process limit:** the **120-process limit is shared by everything on the plan, including the live PHP site.** One Next.js app alone uses about 10–11 threads, and the API and Prisma add more. If the limit is hit, sites return **503 errors**, and that could include the live shop.
- **Single server per app:** each app runs as one standard Node.js server, with no custom ports, no Docker and **no Redis**.
- **Request timeout:** requests are stopped after **120 seconds**. Large imports run in the background, so this is fine.
- **NestJS:** not in Hostinger's list of named frameworks (Next.js, Express and React are). It would need a trial deploy.
- **Unknowns for this project:**
  - How Hostinger builds a **two-app workspace** (this project shares one `package-lock.json`).
  - Whether apps keep running when idle. The hourly tasks need the API to stay awake.
  - Where uploads can be stored so they survive redeploys.
  - The memory available for building.

So it is **possible on paper, but unproven**, and it puts the live site at risk by sharing its process limit.

## 3. The two architectures

### A. Existing Business plan plus external services
- **Website** as Node.js app 1 (`test.mrsmuraari.com`). **API** as Node.js app 2 (`api-test.mrsmuraari.com`); the website's server calls the API over HTTPS.
- **Database:** a new MySQL/MariaDB database on the same plan, with Prisma's connection limit set low (`?connection_limit=5`).
- **Uploads:** a folder outside the app folders (`STORAGE_DIR`). Old images keep being served by the live site.
- **External services, all optional:**
  - Redis: Upstash free tier, only if needed later.
  - Search: OpenSearch not needed; MySQL search is enough at 10k products.
  - Wake-up: an external cron service pinging the API, if Hostinger puts idle apps to sleep.

### B. Hostinger VPS (KVM 2: 2 vCPU, 8 GB RAM, 100 GB NVMe) running everything
- Ubuntu 24.04 with nginx, Node.js 22, PM2, MySQL 8 and HTTPS from Let's Encrypt. Redis on the same server if wanted, free. OpenSearch can be added later (it needs about 2 GB of RAM).
- This is the setup the prepared scripts and templates are written for (`infra/`, `docs/DEPLOYMENT-STAGING.md`).
- The live PHP site stays on the Business plan, completely separate.

## 4. Comparison

| | A. Business plan + external | B. VPS KVM 2 |
|---|---|---|
| **Extra cost** | **₹0** (plan already paid; Upstash and cron have free tiers) | About **₹800/month** introductory, about **₹1,200/month** on renewal, plus GST, with a multi-month term (Hostinger India, late-2026 prices; check before buying) |
| **Risk to the live PHP site** | **Real:** shares 3 GB RAM, 2 CPUs and the 120-process limit, so a traffic spike or build on the new platform can cause 503s on the live shop | **None:** separate server |
| **Proven with this project?** | No. NestJS, workspace build, idle behaviour and storage are unknown. Needs a trial. | Yes. The scripts, nginx and PM2 templates were made for it, and the package build was tested. |
| **Background tasks** | At risk if idle apps are paused | Always running (PM2) |
| **Redis / OpenSearch** | External only | Local, any time |
| **Performance at 10,000+ products** | Adequate at low traffic. Shared CPU with the PHP site; peaks may hit the process limit. | Comfortable: 8 GB RAM, dedicated cores. nginx can serve images directly. |
| **Security** | Hostinger manages the server and patches. Apps are isolated by the hosting account. | You manage it: OS updates, firewall, SSH keys. Full control, and secrets stay on your own server. |
| **Maintenance** | Low (hPanel) | Moderate. About 30 min/month for updates and checking backups (Hostinger VPS offers backup options; check what's included). |
| **Scaling** | Hard ceiling (Business limits) | Upgrade to KVM 4 in hPanel |
| **Webhooks, HTTPS, cookies** | Works with two subdomains. Browsers still talk only to the website, whose server forwards API calls, so logins and cookies are unchanged. Images and webhooks use the API subdomain (`STORAGE_PUBLIC_URL`, webhook URLs). | Works as prepared (one domain; nginx routes `/media`, webhooks and `/realtime` to the API) |

## 5. Recommendation

**For a 10,000+ product marketplace, the most economical reliable option is B: one Hostinger VPS KVM 2, about ₹800–1,200 a month.**

- **Live site:** it keeps the live PHP site fully isolated, your top priority. Option A shares one process limit and 3 GB of memory between the live shop and the new platform.
- **Proven:** it's the only option already tested end-to-end with this project's build, and the scripts are ready.
- **No extra services:** it needs no paid add-ons. Redis is optional and free on the same server, and MySQL search handles 10k products, so OpenSearch can wait.
- **Production later:** after staging, the same VPS can run production (staging can be stopped, or kept beside it at low cost). At about 8 GB RAM there is headroom for Redis and later OpenSearch.

**If you want to try option A first at no cost**, treat it as an experiment:
- Deploy only the staging website and API.
- Watch hPanel's resource usage (processes, memory) on the **live** site during the trial.
- Stop immediately if it rises noticeably.

It needs a few changes before it can be tried: separate API subdomain settings, a low database connection limit, and a storage folder outside the apps. Say if you want those prepared.

Sources (Hostinger documentation and pricing, retrieved 11 Dec 2026):
- [Node.js limits for web and cloud plans](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)
- [How to add a Node.js web app in Hostinger](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
- [Hostinger India VPS pricing](https://www.hostinger.com/in/pricing/vps-hosting)
- [Hostinger VPS price India 2026 (Zoutons)](https://zoutons.com/news/hostinger-vps-price-india-2026)
