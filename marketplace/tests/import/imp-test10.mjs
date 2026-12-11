import fs from 'fs';
import { adminLogin, check, done, sql, upload, waitJob, xlsx } from './imp-lib.mjs';
const I = (n) => `http://127.0.0.1:4599/${n}.png`;
const H = ['Product Code', 'Product Name', 'SKU', 'Description', 'Category', 'Sub Category', 'Colour', 'Size', 'MRP (₹)', 'Selling Price', 'Purchase Price', 'Stock Qty', 'GST %', 'HSN Code',
  'Weight (kg)', 'Main Image', 'Images', 'Variant Image', 'SEO Title', 'Meta Description', 'Focus Keywords', 'Status', 'Supplier', 'Supplier Product ID', 'Fabric', 'Internal Notes'];
const T = Date.now().toString(36).toUpperCase();
const rows = [
  // 1. Silk saree, 3 colours, gallery in one cell (|), variant pictures, supplier category path
  { 'Product Code': `T10-KSS-${T}`, 'Product Name': `Test Kanchipuram Silk Saree ${T}`, SKU: `T10-KSS-${T}-RED`, Description: '<p>Pure silk <b>zari</b> saree.</p><script>alert(1)</script><img src=x onerror=alert(2)>', Category: 'Women Ethnic Wear > Silk Saree',
    Colour: 'Red', Size: 'Free Size', 'MRP (₹)': '₹6,999', 'Selling Price': 4999, 'Purchase Price': 3200, 'Stock Qty': 5, 'GST %': '5%', 'HSN Code': '5007', 'Weight (kg)': 0.8,
    'Main Image': I(`kss-main-${T}`), Images: `${I(`kss-2-${T}`)}|${I(`kss-3-${T}`)} | ${I(`kss-4-${T}`)}`, 'Variant Image': I(`kss-red-${T}`), 'SEO Title': 'Kanchipuram Silk Saree with Zari', 'Meta Description': 'Pure silk Kanchipuram saree.', 'Focus Keywords': 'kanchipuram silk saree, silk saree, wedding saree', Status: 'Active', Fabric: 'Silk', 'Internal Notes': 'ignored column' },
  { 'Product Code': `T10-KSS-${T}`, SKU: `T10-KSS-${T}-GREEN`, Colour: 'Green', Size: 'Free Size', 'MRP (₹)': 6999, 'Selling Price': 4799, 'Stock Qty': 3, 'Variant Image': I(`kss-green-${T}`) },
  { 'Product Code': `T10-KSS-${T}`, SKU: `T10-KSS-${T}-GOLD`, Colour: 'Gold', Size: 'Free Size', 'MRP (₹)': 6999, 'Selling Price': 5299, 'Stock Qty': 0, 'Variant Image': I(`kss-gold-${T}`) },
  // 2. Kurti: 4 sizes x 2 colours = 8 variants
  ...['S', 'M', 'L', 'XL'].flatMap((sz, i) => ['Blue', 'Pink'].map((col, j) => ({ 'Product Code': `T10-CK-${T}`, ...(i + j === 0 ? { 'Product Name': `Test Cotton Kurti ${T}`, Description: 'Breathable cotton kurti', Category: 'Kurtis', 'GST %': 5, 'HSN Code': '6204', 'Weight (kg)': 0.3, 'Main Image': I(`ck-${T}`), Fabric: 'Cotton' } : {}),
    SKU: `T10-CK-${T}-${col}-${sz}`.toUpperCase(), Colour: col, Size: sz, 'MRP (₹)': 1499, 'Selling Price': 999, 'Purchase Price': 520, 'Stock Qty': 10 + i }))),
  // 3. Banarasi: subcategory we do not have -> placed in Sarees (guessed)
  { 'Product Code': `T10-BAN-${T}`, 'Product Name': `Test Banarasi Saree ${T}`, Category: 'Sarees', 'Sub Category': 'Banarasi Sarees', 'MRP (₹)': 8999, 'Selling Price': 7499, 'Stock Qty': 2, 'GST %': 5, 'HSN Code': '5007', 'Main Image': I(`ban-${T}`) },
  // 4. Lehenga: similar name, sizes
  ...['S', 'M', 'L'].map((sz, i) => ({ 'Product Code': `T10-LEH-${T}`, ...(i === 0 ? { 'Product Name': `Test Bridal Lehenga ${T}`, Category: 'Lehenga Choli', 'GST %': 12, 'HSN Code': '6204', 'Weight (kg)': 2.5, Status: 'draft' } : {}), Size: sz, 'MRP (₹)': 25999, 'Selling Price': 19999, 'Stock Qty': 1 })),
  // 5. Dupatta: single item, no size/colour, purchase price above selling price (warning)
  { 'Product Code': `T10-DUP-${T}`, 'Product Name': `Test Chiffon Dupatta ${T}`, Category: 'Dupattas', 'MRP (₹)': 799, 'Selling Price': 499, 'Purchase Price': 550, 'Stock Qty': 20, 'GST %': 5, 'HSN Code': '6214' },
  // 6. Kurta Set: category we do not have at all -> unmapped, admin maps it in the preview
  { 'Product Code': `T10-KS-${T}`, 'Product Name': `Test Kurta Set ${T}`, Category: `Kurta Sets ${T}`, Colour: 'Yellow', Size: 'M', 'MRP (₹)': 2499, 'Selling Price': 1899, 'Stock Qty': 4, 'GST %': 5, 'HSN Code': '6204' },
  // 7. Supplier product id (dedupe key) without SKU -> SKU generated
  { 'Product Name': `Test Chanderi Saree ${T}`, Category: 'Chanderi', Supplier: 'shescale', 'Supplier Product ID': `SUP-${T}-7`, 'MRP (₹)': 3999, 'Selling Price': 2999, 'Stock Qty': 6, 'GST %': 5, 'HSN Code': '5007' },
  // 8. Broken images: 404 and not-an-image -> kept as links with warnings, product still imported
  { 'Product Code': `T10-IMG-${T}`, 'Product Name': `Test Image Problems ${T}`, Category: 'Dupattas', 'MRP (₹)': 999, 'Selling Price': 899, 'Stock Qty': 1, 'Main Image': 'http://127.0.0.1:4599/missing.png', Images: 'http://127.0.0.1:4599/notimage.png|not a url' },
  // 9. Invalid: selling price above MRP
  { 'Product Code': `T10-BAD1-${T}`, 'Product Name': `Test Bad Price ${T}`, Category: 'Kurtis', 'MRP (₹)': 999, 'Selling Price': 1299, 'Stock Qty': 1 },
  // 10. Invalid: GST 7 and HSN letters
  { 'Product Code': `T10-BAD2-${T}`, 'Product Name': `Test Bad Tax ${T}`, Category: 'Kurtis', 'MRP (₹)': 999, 'Selling Price': 899, 'GST %': 7, 'HSN Code': 'ABC', 'Stock Qty': 1 },
];
const file = await xlsx(H, rows);
fs.writeFileSync(new URL('./test10.xlsx', import.meta.url), file);
const a = await adminLogin();
const before = Number(sql('SELECT COUNT(*) FROM products'));

console.log('── preview');
let r = await upload(a, '/api/admin/catalog/import/preview', 'test-10-products.xlsx', file, { source: 'file', duplicateAction: 'update', defaultStatus: 'ACTIVE', downloadImages: 'true' });
check(r.status === 201 && r.j.status === 'preview', 'upload returns a preview', `${r.status} ${r.j.status ?? r.j.message}`);
const job = r.j; const pv = job.preview;
check(Number(sql('SELECT COUNT(*) FROM products')) === before, 'preview saved no products');
check(pv.totalRows === rows.length, 'all rows read', `${pv.totalRows}/${rows.length}`);
check(pv.toCreate === 8 && pv.errorCount === 2, '8 to create, 2 with errors', { toCreate: pv.toCreate, toUpdate: pv.toUpdate, errorCount: pv.errorCount });
check(pv.ignored?.includes('Internal Notes'), 'unknown column reported as ignored', pv.ignored);
const P = (n) => pv.products.find((p) => p.name.startsWith(n));
check(P('Test Kanchipuram')?.variantCount === 3 && P('Test Kanchipuram')?.colours.length === 3, 'saree: 3 colour variants');
check(P('Test Cotton Kurti')?.variantCount === 8, 'kurti: 8 size/colour variants', P('Test Cotton Kurti')?.sizes);
check(P('Test Kanchipuram')?.imagesCount >= 6, 'saree: gallery split on | plus variant pictures', P('Test Kanchipuram')?.imagesCount);
check(P('Test Kanchipuram')?.mappedCategoryName?.startsWith('Sarees > Silk Sarees'), 'supplier path "Women Ethnic Wear > Silk Saree" -> Sarees > Silk Sarees', P('Test Kanchipuram')?.mappedCategoryName);
check(P('Test Banarasi')?.mappedCategoryName?.includes('Sarees'), 'unknown subcategory falls back to Sarees (guessed)', P('Test Banarasi')?.mappedCategoryName);
check(P('Test Bridal Lehenga')?.mappedCategoryName?.startsWith('Lehengas'), '"Lehenga Choli" -> Lehengas', P('Test Bridal Lehenga')?.mappedCategoryName);
check(P('Test Chanderi')?.mappedCategoryName?.startsWith('Sarees > Chanderi Sarees'), '"Chanderi" -> Sarees > Chanderi Sarees', P('Test Chanderi')?.mappedCategoryName);
const unm = pv.unmappedCategories ?? [];
check(unm.length === 1 && unm[0].raw === `Kurta Sets ${T}`, 'only the new "Kurta Sets" category needs a decision', unm.map((u) => u.raw));
check(P('Test Bad Price')?.errors.some((e) => e.includes('above MRP')), 'price above MRP rejected', P('Test Bad Price')?.errors);
check(P('Test Bad Tax')?.errors.some((e) => e.includes('GST')) && P('Test Bad Tax')?.errors.some((e) => e.includes('HSN')), 'bad GST and HSN rejected', P('Test Bad Tax')?.errors);
check(P('Test Chiffon Dupatta')?.warnings.some((w) => w.includes('purchase price')), 'purchase price above selling price warned');
check(Number(sql('SELECT COUNT(*) FROM categories')) === 8, 'no categories created');

console.log('── import');
const kurtis = Number(sql("SELECT id FROM categories WHERE slug='kurtis'"));
r = await a(`/api/admin/catalog/import/${job.id}/commit`, { method: 'POST', body: { options: { duplicateAction: 'update', defaultStatus: 'ACTIVE', downloadImages: true }, categoryMappings: [{ externalName: `Kurta Sets ${T}`, categoryId: kurtis }] } });
check(r.status === 201 && r.j.status === 'queued', 'import confirmed', r.j.status ?? r.j.message);
const { job: fin, secs } = await waitJob(a, job.id);
check(fin.status === 'completed', 'import completed', `${fin.status} in ${secs}s`);
check(fin.created === 8 && fin.updated === 0, '8 products created', { created: fin.created, updated: fin.updated, failed: fin.failed });
check(fin.failed === 2 && Array.isArray(fin.failedRows) && fin.failedRows.length === 2, 'the 2 bad rows are kept for correction', fin.failedRows?.map((f) => f.row));
const pid = (code) => Number(sql(`SELECT p.id FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.sku LIKE '${code}%' LIMIT 1`));
const kss = pid(`T10-KSS-${T}`);
const row = sql(`SELECT name, status, category_id, hsn_code, gst_rate, weight_kg, JSON_UNQUOTE(JSON_EXTRACT(seo,'$.focusKeyword')), JSON_UNQUOTE(JSON_EXTRACT(seo,'$.secondaryKeywords')), JSON_UNQUOTE(JSON_EXTRACT(attributes,'$.fabric')), image, JSON_LENGTH(images) FROM products WHERE id=${kss}`).split('\t');
check(row[1] === 'ACTIVE' && row[2] === sql("SELECT id FROM categories WHERE slug='silk-sarees'"), 'saree active in Silk Sarees', row.slice(1, 3));
check(row[3] === '5007' && Number(row[4]) === 5 && Number(row[5]) === 0.8, 'HSN, GST ("5%"), weight saved', row.slice(3, 6));
check(row[6] === 'kanchipuram silk saree' && row[7] === 'silk saree, wedding saree', 'focus + secondary keywords saved', row.slice(6, 8));
check(row[8] === 'Silk', 'fabric attribute saved');
check(row[9].startsWith('products/') && Number(row[10]) === 3, 'main image + 3 gallery images downloaded into storage', `${row[9]} +${row[10]}`);
const desc = sql(`SELECT description FROM products WHERE id=${kss}`);
check(desc.includes('<b>zari</b>') && !desc.includes('script') && !desc.includes('onerror'), 'description kept formatting, scripts removed', desc);
const vars = sql(`SELECT v.sku, v.color, v.size, v.image, o.mrp, o.price, o.cost_price, (SELECT SUM(quantity) FROM inventory i WHERE i.offer_id=o.id) FROM product_variants v JOIN offers o ON o.variant_id=v.id WHERE v.product_id=${kss} ORDER BY v.id`).split('\n').map((l) => l.split('\t'));
check(vars.length === 3 && vars.every((v) => v[3].startsWith('products/')), '3 variants, each with its own downloaded picture');
check(vars[0][4] === '6999.00' && vars[0][5] === '4999.00' && vars[0][6] === '3200.00' && vars[0][7] === '5', 'MRP "₹6,999", price, purchase price, stock saved', vars[0].slice(4));
check(vars[1][5] === '4799.00' && vars[2][7] === '0', 'per-variant prices and stock', [vars[1][5], vars[2][7]]);
check(Number(sql(`SELECT COUNT(*) FROM product_variants WHERE product_id=${pid(`T10-CK-${T}`)}`)) === 8, 'kurti has 8 variants');
check(sql(`SELECT status FROM products WHERE id=${pid(`T10-LEH-${T}`)}`) === 'DRAFT', 'status "draft" respected');
check(sql(`SELECT category_id FROM products WHERE id=${pid(`T10-KS-${T}`)}`) === String(kurtis), 'Kurta Set placed in Kurtis as chosen in the preview');
check(sql("SELECT COUNT(*) FROM category_mappings WHERE external_key='kurta sets'") === '1', 'choice remembered for next imports');
const chId = Number(sql(`SELECT product_id FROM product_external_refs WHERE external_id='SUP-${T}-7'`));
check(chId > 0 && sql(`SELECT name FROM products WHERE id=${chId}`).startsWith('Test Chanderi'), 'supplier product id linked for duplicate checks');
const img = sql(`SELECT image, images FROM products WHERE id=${pid(`T10-IMG-${T}`)}`);
check(img.includes('missing.png') && img.includes('notimage.png') && !img.includes('not a url'), 'failed downloads kept as links, invalid text dropped', img);
check(Number(sql('SELECT COUNT(*) FROM categories')) === 8, 'still no categories created');
const shop = await a(`/api/catalog/products/${sql(`SELECT slug FROM products WHERE id=${kss}`)}`);
check(shop.status === 200 && shop.j.variants?.length === 3, 'saree visible in the shop API with 3 variants', shop.status);
fs.writeFileSync(new URL('./test10-state.json', import.meta.url), JSON.stringify({ T, jobId: job.id, kss }));
done();
