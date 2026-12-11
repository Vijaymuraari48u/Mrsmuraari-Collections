# Automated tests

Every test here runs only against the local development setup. The helpers refuse any API or web address that isn't `localhost` or `127.0.0.1`, and the SQL helper refuses any MySQL other than `127.0.0.1:3307`. No test talks to the live site, its database, Razorpay, a courier, Google or a real mail server.

## What to start first

From the `marketplace` folder, in separate terminals:

| What | Command | Address |
|---|---|---|
| Private test MySQL | see `.devdb/README.txt` | 127.0.0.1:3307 |
| API | `npm run dev:api` | 127.0.0.1:4000 |
| Web app | `npm run dev:web` | localhost:3000 |
| Sandbox (payments, couriers, Google, search, email) | `npm run test:sandbox` | 127.0.0.1:4010, SMTP 127.0.0.1:2525 |

The sandbox only works because `apps/api/.env` points the providers at it (`RAZORPAY_API_BASE`, `SHIPROCKET_API_BASE`, `ITHINK_API_BASE`, `GOOGLE_TOKENINFO_URL`, `SMTP_HOST`). In production the API refuses to start while any of these point anywhere except the official hosts.

The admin password is read from `TEST_ADMIN_PASSWORD`, or from `.devdb/README.txt`.

## Commands

| Command | What it runs |
|---|---|
| `npm run test:unit` | Jest unit tests in `apps/api/test` |
| `npm run test:api` | API flows in `tests/api` (admin, seller, affiliate, password reset, withdrawal limit, payments and refunds, shipping, search, Google sign-in) |
| `npm run test:import` | Product import tests in `tests/import`, plus a sweep of every shop and admin page |
| `npm run test:bulk` | Large bulk import (slow) |
| `npm run test:e2e` | Playwright browser tests in `tests/e2e`, on desktop, tablet and mobile sizes, using the installed Chrome |
| `npm run test:all` | All of the above except bulk |
| `npm run lint` | ESLint over the API, web app and tests (also runs inside `next build`) |
| `npm run check:providers -w apps/api` | Read-only check of the Razorpay, SMTP, Shiprocket and Google settings in `apps/api/.env` (after `npm run build -w apps/api`) |

Run one script on its own with `node tests/api/shipping.mjs`, for example.

### Tracking test (Facebook Pixel and Google tag)

`tests/e2e/tracking.spec.ts` checks that tracking stays off on the normal dev server. Its second half needs a separate web server with fake test IDs, and is skipped unless `MM_TRACKING_WEB` is set:

```
cd apps/web
NEXT_DIST_DIR=.next-tracking NEXT_PUBLIC_APP_ENV=staging NEXT_PUBLIC_TRACKING_ENABLED=true \
  NEXT_PUBLIC_FB_PIXEL_ID=123456789012345 NEXT_PUBLIC_GOOGLE_TAG_ID=G-TESTONLY01 npx next dev -p 3100
# in another terminal, from marketplace/
MM_TRACKING_WEB=http://localhost:3100 npx playwright test tests/e2e/tracking.spec.ts --project=desktop
```

The real Facebook and Google scripts are replaced by stubs in the browser, so nothing reaches either company.

## Notes

- Tests create their own uniquely named records (sellers, affiliates, orders, products), so they can be re-run without clearing the database. They never delete existing data.
- Each run sends a unique `x-forwarded-for` address, so the per-address sign-up limits don't block repeated runs.
- Screenshots from the responsive test go to `tests/e2e/.screens/`; results and reports go to `tests/e2e/.results/` and `.report/`. All three are git-ignored.
- `tests/mocks/sandbox-server.mjs` imitates the providers' APIs closely enough to test our code. It doesn't prove the real services behave the same way. Before going live, repeat the payment, courier and Google checks with real test accounts.
