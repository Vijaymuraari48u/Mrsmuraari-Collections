import fs from 'fs';
import { adminLogin, check, done, sql, upload, waitJob } from './imp-lib.mjs';
const st = JSON.parse(fs.readFileSync(new URL('./test10-state.json', import.meta.url)));
const file = fs.readFileSync(new URL('./test10.xlsx', import.meta.url));
const a = await adminLogin();
const count = () => Number(sql('SELECT COUNT(*) FROM products')); const vcount = () => Number(sql('SELECT COUNT(*) FROM product_variants'));
const p0 = count(), v0 = vcount(), img0 = Number(sql('SELECT COUNT(*) FROM imported_images'));
check(sql(`SELECT o.mrp FROM offers o JOIN product_variants v ON v.id=o.variant_id WHERE v.sku='T10-KSS-${st.T}-RED'`) === '6999.00' && sql(`SELECT SUM(i.quantity) FROM inventory i JOIN offers o ON o.id=i.offer_id JOIN product_variants v ON v.id=o.variant_id WHERE v.sku='T10-KSS-${st.T}-RED'`) === '5', 'first import stock/MRP correct');

console.log('── same file again');
// Staff edited the saree name in the admin panel meanwhile; the file has no change for it.
const slugBefore = sql(`SELECT slug FROM products WHERE id=${st.kss}`);
let r = await upload(a, '/api/admin/catalog/import/preview', 'test-10-products-again.xlsx', file, { downloadImages: 'true' });
check(r.j.preview.toCreate === 0 && r.j.preview.toUpdate === 8, 'preview: 0 new, 8 updates (matched by SKU / supplier id)', { c: r.j.preview.toCreate, u: r.j.preview.toUpdate });
check(r.j.preview.unmappedCategories.length === 0, 'Kurta Sets now maps automatically (remembered)');
await a(`/api/admin/catalog/import/${r.j.id}/commit`, { method: 'POST', body: {} });
let { job } = await waitJob(a, r.j.id);
check(job.status === 'completed' && job.created === 0 && job.updated === 8, 're-import updated 8, created 0', { s: job.status, c: job.created, u: job.updated });
check(count() === p0 && vcount() === v0, 'no duplicate products or variants', { products: count() - p0, variants: vcount() - v0 });
check(Number(sql('SELECT COUNT(*) FROM imported_images')) === img0, 'images not downloaded twice (cache)');
check(sql(`SELECT slug FROM products WHERE id=${st.kss}`) === slugBefore, 'product URL (slug) unchanged by re-import');

console.log('── empty cells keep existing data');
const csv = `sku,price,stock\nT10-KSS-${st.T}-RED,4599,9\n`;
r = await upload(a, '/api/admin/catalog/import/preview', 'price-update.csv', Buffer.from(csv));
check(r.j.preview?.toUpdate === 1 && r.j.preview?.errorCount === 0, 'price/stock-only file accepted as an update', r.j.preview?.errorCount ? r.j.preview.products[0].errors : '');
await a(`/api/admin/catalog/import/${r.j.id}/commit`, { method: 'POST', body: {} });
({ job } = await waitJob(a, r.j.id));
const after = sql(`SELECT p.name, p.description IS NOT NULL, p.category_id, p.hsn_code, JSON_UNQUOTE(JSON_EXTRACT(p.seo,'$.focusKeyword')), o.mrp, o.price, o.cost_price, v.color, v.image IS NOT NULL, (SELECT SUM(quantity) FROM inventory i WHERE i.offer_id=o.id) FROM products p JOIN product_variants v ON v.product_id=p.id JOIN offers o ON o.variant_id=v.id WHERE v.sku='T10-KSS-${st.T}-RED'`).split('\t');
check(job.updated === 1 && after[6] === '4599.00' && after[10] === '9', 'price and stock updated', [after[6], after[10]]);
check(after[0].startsWith('Test Kanchipuram') && after[1] === '1' && after[3] === '5007' && after[4] === 'kanchipuram silk saree' && after[5] === '6999.00' && after[7] === '3200.00' && after[8] === 'Red' && after[9] === '1',
  'name, description, category, HSN, SEO, MRP, purchase price, colour, picture all kept', after);

console.log('── correct failed rows and re-import');
const first = (await a(`/api/admin/catalog/import/${st.jobId}`)).j;
const failedCsv = (await a(`/api/admin/catalog/import/${st.jobId}/failed`)).t;
check(failedCsv.includes('error') && failedCsv.includes('above MRP') && failedCsv.includes('Product Name'), 'failed rows download has original columns + reason');
const fixed = first.failedRows.map((f) => ({ ...f.data, 'Selling Price': f.data['Selling Price'] === '1299' ? '899' : f.data['Selling Price'], 'GST %': f.data['GST %'] === '7' ? '5' : f.data['GST %'], 'HSN Code': f.data['HSN Code'] === 'ABC' ? '6204' : f.data['HSN Code'] }));
r = await a(`/api/admin/catalog/import/${st.jobId}/retry-failed`, { method: 'POST', body: { rows: fixed } });
check(r.status === 201 && r.j.parentJobId === st.jobId, 'retry job created and linked to the original', `${r.status} ${r.j.status ?? r.j.message}`);
({ job } = await waitJob(a, r.j.id));
check(job.status === 'completed' && job.created === 2 && job.failed === 0, 'both corrected products created', { s: job.status, c: job.created, f: job.failed, e: job.errors });
check(count() === p0 + 2, 'only the 2 corrected products were added');
r = await a(`/api/admin/catalog/import/${st.jobId}/retry-failed`, { method: 'POST', body: { rows: fixed } });
({ job } = await waitJob(a, r.j.id));
check(job.created === 0 && job.updated === 2 && count() === p0 + 2, 'running the same correction twice updates, never duplicates', { c: job.created, u: job.updated });
done();
