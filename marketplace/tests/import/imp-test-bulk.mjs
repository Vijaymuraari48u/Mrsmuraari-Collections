import { adminLogin, check, done, sql, upload } from './imp-lib.mjs';
const N = Number(process.argv[2] || 1000); const T = Date.now().toString(36).toUpperCase();
const cats = ['Silk Sarees', 'Cotton Saree', 'Kurtis', 'Lehenga', 'Dupatta'];
const lines = ['product_code,name,sku,category,color,size,mrp,price,cost_price,stock,gst_rate,hsn_code,weight_kg,image,images,seo_title,focus_keywords'];
for (let i = 1; i <= N; i++) for (const [j, col] of ['Red', 'Blue', 'Green'].entries())
  lines.push([`BULK-${T}-${i}`, j === 0 ? `Bulk Product ${T} ${i}` : '', `BULK-${T}-${i}-${col}`.toUpperCase(), j === 0 ? cats[i % 5] : '', col, 'Free Size', 1999, 1499 - j * 50, 800, 5 + j, j === 0 ? 5 : '', j === 0 ? '6204' : '', j === 0 ? 0.5 : '',
    j === 0 ? `http://127.0.0.1:4599/bulk-${T}-${i}.png` : '', j === 0 ? `http://127.0.0.1:4599/bulk-${T}-${i}-b.png|http://127.0.0.1:4599/bulk-${T}-${i}-c.png` : '', j === 0 ? `"Bulk Product ${i}, Free Size"` : '', j === 0 ? `"bulk product ${i}, ethnic"` : ''].join(','));
const csv = Buffer.from(lines.join('\n') + '\n');
const a = await adminLogin();
const p0 = Number(sql('SELECT COUNT(*) FROM products'));
let t0 = Date.now();
let r = await upload(a, '/api/admin/catalog/import/preview', `bulk-${N}.csv`, csv, { downloadImages: 'true' });
const pvSecs = ((Date.now() - t0) / 1000).toFixed(1);
check(r.j.status === 'preview' && r.j.preview.toCreate === N && r.j.preview.errorCount === 0, `preview of ${N * 3} rows: ${N} products to create`, `${pvSecs}s, ${r.j.preview?.toCreate} create, ${r.j.preview?.errorCount} errors`);
await a(`/api/admin/catalog/import/${r.j.id}/commit`, { method: 'POST', body: {} });
// watch progress move
const seen = new Set(); t0 = Date.now(); let j;
do { await new Promise((res) => setTimeout(res, 1500)); j = (await a(`/api/admin/catalog/import/${r.j.id}`)).j; seen.add(j.processed); } while (['queued', 'running'].includes(j.status) && Date.now() - t0 < 900000);
const secs = ((Date.now() - t0) / 1000).toFixed(0);
check(j.status === 'completed' && j.created === N && j.failed === 0, `${N} products imported`, `${j.status} in ${secs}s (${(N / secs).toFixed(1)} products/s), created ${j.created}, failed ${j.failed}`);
check(seen.size >= 3, 'progress updated while running', `${seen.size} different progress values`);
check(Number(sql('SELECT COUNT(*) FROM products')) === p0 + N, 'product count matches');
check(Number(sql(`SELECT COUNT(*) FROM product_variants WHERE sku LIKE 'BULK-${T}-%'`)) === N * 3, `${N * 3} variants`);
check(Number(sql(`SELECT COUNT(*) FROM products p JOIN product_variants v ON v.product_id=p.id AND v.is_default=0 WHERE v.sku LIKE 'BULK-${T}-%-RED' AND p.image LIKE 'products/%' AND JSON_LENGTH(p.images)=2`)) === N, 'every product has 3 downloaded images');
const uncategorised = Number(sql(`SELECT COUNT(*) FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.sku LIKE 'BULK-${T}-%-RED' AND p.category_id IS NULL`));
check(uncategorised === 0, 'all bulk products categorised (incl. "Cotton Saree", "Lehenga", "Dupatta")', uncategorised);
console.log('── rollback');
r = await a(`/api/admin/catalog/import/${r.j.id}/rollback`, { method: 'POST' });
check(r.j.deleted === N && r.j.archived === 0, 'rollback removed the imported products', r.j);
check(Number(sql('SELECT COUNT(*) FROM products')) === p0 && Number(sql(`SELECT COUNT(*) FROM product_variants WHERE sku LIKE 'BULK-${T}-%'`)) === 0, 'database back to the count before the import');
done();
