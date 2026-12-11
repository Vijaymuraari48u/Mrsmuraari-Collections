# Product Import — how to use it

Admin panel → **Catalogue → Product Import** (`/admin/import`).
Requires the `catalog.write` permission.

## Importing an Excel or CSV file (step by step)

1. Click **Excel (.xlsx) Template** (or **CSV Template**) and fill it in.
   The Excel template has an **Instructions** sheet explaining every column.
2. Choose the options:
   - **Duplicate SKU / ID handling**: *Update existing products* (normal) or *Skip duplicates*.
   - **Default Product Status**: used for rows whose `status` cell is empty.
   - **Copy images into our storage** (on by default): pictures are downloaded once and served
     from our own server, so the shop never depends on a supplier's website.
   - **Stock belongs to**: *MrsMuraari stock* (normal) or a supplier (their stock is kept separately
     and updated by supplier sync).
3. Choose the file. Nothing is saved yet: you see a **preview** with
   new products, updates, errors and warnings for every product.
4. If some supplier categories do not match ours, pick one of our categories for each.
   The choice is remembered for future files.
5. Click **Confirm & Import**. Progress, created, updated and failed counts update live.
6. If rows failed: fix them in the table on the page and press re-import, **or** click
   **Download Failed CSV**, correct the file in Excel and upload it again.
   Products that already imported are matched by SKU and are never duplicated.
7. Made a mistake? **Undo / Rollback** deletes the products that import created
   (products that have orders are archived instead). Updated products keep their new values.

### Columns

One row per size/colour. Rows with the same `product_code` become one product with variants.
Common spellings are understood (e.g. "Product Name", "Selling Price", "MRP (₹)", "Colour", "GST %",
"Purchase Price", "Stock Qty", "Main Image"). Unknown columns are listed in the preview and ignored.

| Column | Notes |
|---|---|
| product_code | Groups rows into one product. Also used to recognise the product next time. |
| name | Required for new products. |
| sku | Unique per size/colour. Same SKU next time = update, never a duplicate. Generated if empty. |
| description, highlights | Simple HTML allowed. Scripts and unsafe code are removed automatically. |
| seo_title, meta_description, focus_keywords | Keywords: first = focus keyword, the rest = secondary. |
| mrp, price, cost_price | Rupees. "₹6,999" is fine. Price may not exceed MRP. Purchase price is private. |
| gst_rate, hsn_code | GST 0/3/5/12/18/28/40 ("5%" or 0.05 also accepted). HSN 4–8 digits. |
| category, subcategory | Matched to OUR categories. Our category structure is never changed. |
| image, images, variant_image | `images` takes several links separated by `\|` in one cell. |
| color, size, stock | Stock is a whole number. |
| weight_kg (or weight_g) | Shipping weight. |
| status | active, draft, inactive, out of stock, archived. |
| supplier, supplier_product_id | Optional. Prevents duplicates across supplier files. |
| fabric, occasion, pattern | Optional product attributes. |

### Rules the import enforces
- **Empty cells keep existing data.** A file with only `sku,price,stock` changes only price and stock.
- **Product web addresses (URLs) never change** on re-import.
- **Categories are never created.** Unmatched products are saved as *Draft* (hidden) until a category is chosen.
- A product is imported completely or not at all (one bad size row fails the whole product, so the
  corrected file re-creates it cleanly).
- Files up to 20,000 rows / 50 MB. Measured: 1,000 products × 3 variants with 3,000 image downloads in about 90 seconds.
- If the server restarts during an import, the import resumes automatically within about 2 minutes.

## Supplier API
**Supplier API Import** tab: browse a connected supplier's catalogue, import selected items and sync stock.
Supplier categories go through the same category mapping. Supplier stock is kept on separate supplier
offers, updated only by supplier sync — it never overwrites MrsMuraari's manually managed stock.

## Old website migration (technician)

Two routes. Neither ever writes to the old website or its backup.

### A. Full migration (products, customers, orders, coupons, affiliates…) — recommended
Command-line script `apps/api/src/scripts/legacy-import.ts`. Keeps every original id (products, variants,
customers, orders, order lines…), so order history stays linked to the right products and customers.

1. Restore a **copy** of the old database backup into a staging MySQL (never the live server).
2. Create an **empty** new-platform database and apply the migrations (see "Database changes").
3. Run first as a dry run, then for real:
   ```
   DATABASE_URL=<new empty db> LEGACY_STORE_DATABASE_URL=<staging copy> npm run build -w apps/api
   DATABASE_URL=... LEGACY_STORE_DATABASE_URL=... npm run legacy:import -w apps/api -- --dry-run
   DATABASE_URL=... LEGACY_STORE_DATABASE_URL=... npm run legacy:import -w apps/api
   ```
   The old database is opened in a READ ONLY session. Re-running only adds missing rows; it never
   overwrites (tested 3 runs in a row → identical counts).
4. Compare counts with the old admin panel.

### B. Products only, from a `.sql` backup file — admin panel
**Legacy DB Backup (.sql)** tab. The file is parsed as text (no SQL is executed). Product and variant ids are
kept, the old `price` is used as MRP and `offer_price` as the selling price, old categories are matched by
name. Existing products are skipped unless *overwrite* is ticked; even then a product is only overwritten
when it is verified to be the same item (same slug, SKU or old variant id).

## Database changes (development)

Migration `apps/api/prisma/migrations/20261210120000_product_import` adds tables `category_mappings`,
`product_external_refs`, `imported_images` and columns on `import_jobs`. It only adds; nothing is dropped.

Rollback: `apps/api/prisma/rollbacks/20261210120000_product_import.down.sql`
(then `npx prisma migrate resolve --rolled-back 20261210120000_product_import`).
Rolling back removes saved category mappings and supplier-id links; products, stock and orders are untouched.

Applying to production is a deployment step that needs the owner's approval
(`npm run prisma:deploy -w apps/api` against the production database). It has **not** been run.

## Tests
- `apps/api/test/import-units.spec.ts`, `apps/api/test/product-import.spec.ts` (`npm test -w apps/api`).
- End-to-end scripts against the running app: `tests/import/` (10 products, re-import, failed-row
  correction, supplier stock, vendor upload, `.sql` backup, 1,000-product bulk + rollback).
