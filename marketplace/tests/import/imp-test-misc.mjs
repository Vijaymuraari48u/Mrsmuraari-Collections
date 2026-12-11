import { adminLogin, browser, check, done, sql, upload, waitJob } from './imp-lib.mjs';
const T = Date.now().toString(36).toUpperCase();
const a = await adminLogin();

console.log('── supplier stock kept separate from our stock');
let sup = (await a('/api/admin/suppliers')).j.find?.((s) => s.code === 'testsup');
if (!sup) sup = (await a('/api/admin/suppliers', { method: 'POST', body: { code: 'testsup', name: 'Test Supplier', adapter: 'csv' } })).j;
check(!!sup?.id, 'test supplier exists', sup?.id);
// 1) our own stock for an item
let r = await upload(a, '/api/admin/catalog/import/preview', 'own.csv', Buffer.from(`product_code,name,sku,category,mrp,price,stock\nSEP-${T},Separate Stock Saree ${T},SEP-${T}-1,Silk Sarees,2999,1999,7\n`), { downloadImages: 'false' });
await a(`/api/admin/catalog/import/${r.j.id}/commit`, { method: 'POST', body: {} }); await waitJob(a, r.j.id);
// 2) the supplier's file for the same item with supplier stock
r = await upload(a, '/api/admin/catalog/import/preview', 'supplier.csv', Buffer.from(`sku,supplier_product_id,mrp,price,cost_price,stock\nSEP-${T}-1,EXT-${T},2999,1899,1200,40\n`), { downloadImages: 'false', stockOwner: sup.id, source: 'testsup' });
check(r.j.preview?.toUpdate === 1, 'supplier file matched the existing product', r.j.preview?.products?.[0]?.errors);
await a(`/api/admin/catalog/import/${r.j.id}/commit`, { method: 'POST', body: {} });
const { job } = await waitJob(a, r.j.id);
const offers = sql(`SELECT o.seller_type, o.supplier_id, o.price, (SELECT SUM(quantity) FROM inventory i WHERE i.offer_id=o.id) FROM offers o JOIN product_variants v ON v.id=o.variant_id WHERE v.sku='SEP-${T}-1' ORDER BY o.seller_type`).split('\n').map((l) => l.split('\t'));
const own = offers.find((o) => o[0] === 'FIRST_PARTY'); const sp = offers.find((o) => o[0] === 'SUPPLIER');
check(job.status === 'completed' && own && sp, 'two separate offers: ours and the supplier\'s', offers);
check(own?.[3] === '7' && own?.[2] === '1999.00', 'our manual stock (7) and price untouched by the supplier file', own);
check(sp?.[1] === String(sup.id) && sp?.[3] === '40' && sp?.[2] === '1899.00', 'supplier stock (40) and price on the supplier offer', sp);
check(sql(`SELECT reason FROM inventory_movements m JOIN inventory i ON i.id=m.inventory_id JOIN offers o ON o.id=i.offer_id WHERE o.seller_type='SUPPLIER' AND o.supplier_id=${sup.id} ORDER BY m.id DESC LIMIT 1`) === 'supplier_import', 'supplier stock change logged separately');
check(sql(`SELECT COUNT(*) FROM product_external_refs WHERE source='testsup' AND external_id='EXT-${T}'`) === '1', 'supplier product id recorded');

console.log('── templates');
const csvT = await a('/api/admin/catalog/import/template');
check(csvT.status === 200 && csvT.t.startsWith('product_code,name,sku'), 'CSV template downloads');
const xr = await a('/api/admin/catalog/import/template?format=xlsx');
check(xr.status === 200 && (xr.headers.get('content-type') || '').includes('spreadsheetml'), 'Excel template downloads');
// The template itself must preview cleanly (its example SKUs are unique to this run).
const tmpl = csvT.t.replaceAll('MM-KSS-001', `TPL-KSS-${T}`).replaceAll('MM-CK-002', `TPL-CK-${T}`);
r = await upload(a, '/api/admin/catalog/import/preview', 'template.csv', Buffer.from(tmpl), { downloadImages: 'false' });
check(r.j.preview?.toCreate === 2 && r.j.preview?.errorCount === 0, 'template example rows validate (2 products, 0 errors)', r.j.preview?.products?.flatMap((p) => p.errors));
check(r.j.preview?.products?.find((p) => p.variantCount === 2 && p.colours?.length === 2), 'template saree: 2 colours');
await a(`/api/admin/catalog/import/${r.j.id}`, { method: 'GET' });

console.log('── vendor bulk upload');
const v = browser(); const em = `imp.${T.toLowerCase()}@seller.test`;
await v('/api/vendor/register', { method: 'POST', body: { displayName: `Import Vendor ${T}`, name: 'V', email: em, phone: '9000000333', password: 'VendorPass123' } });
await v('/api/vendor/auth/login', { method: 'POST', body: { email: em, password: 'VendorPass123' } });
const vid = (await v('/api/vendor/me')).j.id;
await a(`/api/admin/vendors/${vid}`, { method: 'PUT', body: { status: 'APPROVED' } });
const vcsv = `product_code,name,sku,category,color,size,mrp,price,stock\nVEN-${T},Vendor Kurti ${T},VEN-${T}-M,Kurtis,Blue,M,1299,899,5\nVEN-${T},,VEN-${T}-L,,Blue,L,1299,899,4\nVEN2-${T},Vendor Bad ${T},VEN2-${T}-1,Kurtis,,,500,900,1\n`;
r = await upload(v, '/api/vendor/products/import', 'vendor.csv', Buffer.from(vcsv));
check(r.status === 201, 'vendor upload accepted', r.status);
let vj; for (let i = 0; i < 30; i++) { await new Promise((res) => setTimeout(res, 700)); vj = (await v(`/api/vendor/products/import/${r.j.id}`)).j; if (['completed', 'failed'].includes(vj.status)) break; }
check(vj.status === 'completed' && vj.created === 1 && vj.failed === 1, 'vendor: 1 product created, bad row reported', { s: vj.status, c: vj.created, f: vj.failed, e: vj.errors });
const vp = sql(`SELECT p.status, p.created_by_vendor, o.seller_type, o.vendor_id, o.approval_status FROM products p JOIN offers o ON o.product_id=p.id WHERE p.name='Vendor Kurti ${T}' LIMIT 1`).split('\t');
check(vp[0] === 'DRAFT' && vp[1] === String(vid) && vp[2] === 'VENDOR' && vp[4] === 'pending', 'vendor product waits for review (draft, pending offer)', vp);
const other = (await v(`/api/vendor/products/import/${job.id}`)).status;
check(other === 404, "vendor cannot see an admin import job", other);
const adminOnly = await v('/api/admin/catalog/import/jobs');
check(adminOnly.status === 401 || adminOnly.status === 403, 'vendor cannot use the admin import', adminOnly.status);

console.log('── admin page');
const page = await a('/admin/import');
check(page.status === 200, 'Product Import page loads', page.status);
done();
