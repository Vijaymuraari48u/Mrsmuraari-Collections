# Development progress report — 10 Dec 2026 (Product Import & Migration)

Everything below was done and tested on the **private test environment only**
(test MySQL on port 3307, database `mrsmuraari_market_dev`, API on :4000, web on :3000).
The live website, its database, its backup files, Hostinger, DNS and the MySQL accounts
`mm_user` / `mm_dev` were not touched. No production migration or deployment command was run.

## Ready for tomorrow
Admin → **Catalogue → Product Import**: upload an Excel (.xlsx) or CSV file → preview → choose categories
for anything unmatched → Confirm & Import. No database editing is needed. User guide: `docs/PRODUCT-IMPORT.md`.

## Features completed and tested
| Requirement | Status | Tested by |
|---|---|---|
| Excel (.xlsx) and CSV import | Done | 10-product .xlsx, CSV files, 3,000-row CSV |
| Supplier API import | Existing module; now uses shared category mapping and supplier-id duplicate check | code review + type-check (no live supplier credentials in test) |
| Old website database backup | `.sql` upload (products) and full command-line migration (products, customers, orders…) | mock old-site database, 14 + 9 checks |
| "Product Import" admin section | Done (tabs: Excel/CSV, Supplier API, Legacy .sql, History & mappings) | page loads, end-to-end tests through the web app |
| Name, SKU, description, SEO title/meta, focus keywords, MRP, selling, purchase price, GST, HSN, categories + subcategories, multiple images, colours, sizes, variants, stock, weight, status | Done | 10-product test checks each field in the database |
| Several image links in one cell separated by \| | Done; images copied into our storage, cached | 3 gallery + per-colour images per product |
| Automatic supplier → MrsMuraari category mapping; never replaces our categories | Done; unknown ones asked in the preview and remembered | "Women Ethnic Wear > Silk Saree" → Silk Sarees, "Lehenga Choli" → Lehengas, "Kurta Sets" asked once then remembered; category count unchanged |
| No duplicates (SKU + supplier product id) | Done | same file imported twice → 0 new, 8 updated |
| Preview before saving | Done (nothing written until Confirm) | product count unchanged after preview |
| Progress, successes, failures, error messages | Done (live progress, per-row reasons) | 60 progress updates during bulk import |
| Correct failed rows and re-import without duplicating | Done (edit on page or download failed CSV) | corrected rows created; repeated twice → updates only |
| Preserve old product ids and order links; no overwrite without validation | Done | ids 101/205/333, variants 5001/5002, orders 1001/1002 and their lines kept; unrelated product with same id refused |
| Supplier stock separate from manual stock | Done (separate supplier offers) | manual stock 7 untouched while supplier stock 40 stored separately |
| Migrations and rollback | Done | migration applied to test DB; rollback SQL provided |
| 10 products first, then bulk | Done | 10-product test 38/38; 1,000 products × 3 variants in ~90 s, rollback restores counts |
| Not deployed to live | Confirmed | — |

### Problems found and fixed along the way
1. **Security**: product descriptions are shown as HTML; sellers and supplier files could have injected
   scripts. All product descriptions/highlights are now cleaned on save (`sanitize-html`, pinned to 2.13.1
   so it works on every Node version).
2. **Image downloader safety**: refuses internal network addresses in production, checks every redirect,
   8 MB limit, images only.
3. **Restart safety**: an import interrupted by a server restart used to stay "running" forever.
   It now resumes automatically (tested: stuck job resumed and finished, no duplicates).
4. **Old-site `.sql` import** (written by a second agent, see below) would have sold every migrated product
   at full MRP (old `price` = MRP, `offer_price` = selling price), mapped products into unrelated categories
   by number, ignored most columns of standard `mysqldump` files and could overwrite an unrelated product with
   the same id. All four fixed and tested.
5. **Full migration script**: re-running it duplicated offers and doubled stock (MySQL unique keys ignore
   NULLs); it crashed on old databases without `users.aff_id`. Both fixed; 3 runs in a row give identical counts.
6. Re-import used to change product web addresses when a name changed; slugs are now kept.
7. Empty cells used to erase existing data on update; now they keep it.
8. Supplier-less rows were linked to a bogus source called "item"; fixed.
9. Rollback now also protects products whose orders reference them directly (old-site orders).

## Build and test results (final run)
- API type-check: pass. Web type-check: pass.
- Production builds: API compile pass; web `next build` pass (built into a separate folder).
- API unit/integration tests: **38/38 pass** (3 suites).
- End-to-end import scripts against the running app: **93/93 checks pass**
  (10 products 38, re-import/correction 15, supplier stock/templates/vendor/page 17, `.sql` backup 14, bulk 9).
- Regression: 48 shop/admin pages load; admin API sweep 51/51; seller portal 34/34; affiliate portal 30/30;
  sell-existing 9/9; password reset 16/16; order flow passes (the oversized refund is correctly refused).

## Database changes (development only)
- Migration `20261210120000_product_import` applied to `mrsmuraari_market_dev` (adds 3 tables + columns on
  `import_jobs`; drops nothing). Rollback: `apps/api/prisma/rollbacks/20261210120000_product_import.down.sql`.
- Test data in the test database: categories Sarees (Silk/Cotton/Chanderi), Kurtis, Lehengas, Dupattas;
  test products from the import tests; a test supplier `testsup`; test vendors. Temporary mock databases used
  for the migration test were deleted afterwards and their grants removed.

## Files created
- `apps/api/src/modules/catalog/category-mapper.service.ts`, `image-fetcher.service.ts`
- `apps/api/src/common/html.ts`
- `apps/api/prisma/migrations/20261210120000_product_import/migration.sql`
- `apps/api/prisma/rollbacks/20261210120000_product_import.down.sql`
- `apps/api/test/import-units.spec.ts`
- `docs/PRODUCT-IMPORT.md`, `docs/PROGRESS-REPORT-2026-12-10.md`
- `tests/import/` (end-to-end test scripts, local image server, mock old-site database)

## Files modified
- `apps/api/src/modules/catalog/import.service.ts` (rewritten: preview, mapping, merge, images, progress, failed rows, rollback, resume)
- `apps/api/prisma/schema.prisma`, `apps/api/src/modules/catalog/catalog.service.ts`, `catalog.module.ts`,
  `catalog.controller.ts`, `legacy-backup.service.ts`, `apps/api/src/modules/suppliers/suppliers.service.ts`,
  `apps/api/src/scripts/legacy-import.ts`, `apps/web/src/app/admin/(panel)/import/page.tsx`,
  `apps/api/package.json` (+ `sanitize-html` 2.13.1, `@types/sanitize-html`), `package-lock.json`.

## Important: a second AI agent edited the same files at the same time
While this work was running, another agent (not a Claude session — most likely the IDE's built-in assistant)
created `legacy-backup.service.ts`, the Product Import page, new controller routes, a supplier change,
`test/product-import.spec.ts` and an extra `rollback.sql` in the migration folder (removed on 11 Dec as a duplicate of the file in `prisma/rollbacks/`; a copy is kept outside the project). One of its files
(`import.service.ts`) was overwritten by this work before the overlap was noticed; its page and controller were then
kept and connected to this import engine, and its code was reviewed and fixed (point 4 above). It also rebuilt the
web app's `.next` folder during testing, which broke the dev server until it was restarted.
**Recommendation:** run only one agent on this project at a time.

## Still incomplete / known issues
- The wider list (storefront design polish, responsive review, etc.) was not worked on in this session: the
  import system took the whole session. Current state: all shop, admin, seller and affiliate pages load and
  their main flows pass, but no visual/mobile review has been done.
- In the preview, only categories with **no** match can be changed; "guessed" matches (shown as "(guessed)")
  can be corrected on the product afterwards.
- The admin `.sql` upload handles products/categories/variants/images only (up to 50 MB) and runs while you wait;
  use the command-line migration for the full database.
- `npm audit`: 11 high / 27 moderate warnings in existing dependencies (e.g. `nodemailer`, `exceljs`→`unzipper`,
  `next`→`postcss`, `prisma`). None introduced by this work; upgrading needs its own test pass.
- The project folder is not a Git repository, so no commits were made.

## Exact next steps
1. Tomorrow: open `/admin/import`, download the Excel template, fill in a few products, upload, check the preview, import.
   (On the test environment: start servers as described in `.devdb/README.txt`.)
2. To migrate the old site: provide a copy of the old database backup; it will be restored into the private test
   server and migrated with the command-line script (dry run first).
3. Before going live (needs your approval): apply the two migrations to the production database
   (`npm run prisma:deploy -w apps/api`), set `WEB_URL`, `STORAGE_PUBLIC_URL`, SMTP and Razorpay keys.
4. Decide on dependency upgrades (`nodemailer` first) and set up Git.
5. Keep one AI agent working on the project at a time.
