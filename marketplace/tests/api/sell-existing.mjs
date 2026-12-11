import { adminPassword, WEB } from '../_env.mjs';
const adminPw = adminPassword();
let pass = 0, fail = 0;
const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', label, extra); };
const browser = () => { const jar = {}; return async (path, { method = 'GET', body } = {}) => {
  const r = await fetch(WEB + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); jar[k] = v.join('='); }
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, j, t }; }; };
const seller = browser(), admin = browser();
const stamp = Date.now().toString(36);
await seller('/api/vendor/register', { method: 'POST', body: { displayName: `Sell Test ${stamp}`, name: 'S', email: `sell.${stamp}@seller.test`, phone: '9000000222', password: 'SellPass1234' } });
await seller('/api/vendor/auth/login', { method: 'POST', body: { email: `sell.${stamp}@seller.test`, password: 'SellPass1234' } });
const vid = (await seller('/api/vendor/me')).j.id;
await admin('/api/admin/auth/login', { method: 'POST', body: { email: 'admin@mrsmuraari.local', password: adminPw } });
await admin(`/api/admin/vendors/${vid}`, { method: 'PUT', body: { status: 'APPROVED' } });

let r = await seller('/vendor/products/sell'); check(r.status === 200, 'sell-existing page renders', r.status);
r = await seller('/vendor/products'); check(r.status === 200 && r.t.includes('/vendor/products/sell'), 'products page links to it');
r = await seller('/api/catalog/products?q=silk&pageSize=24'); check(r.status === 200 && r.j.items?.length > 0, 'catalogue search works for a signed-in seller', `${r.j.items?.length} result(s)`);
const p = (await seller(`/api/catalog/products/${r.j.items[0].slug}`)).j;
const v = p.variants[0];
check(!!v.buyBox, 'variant shows current best price', `${v.buyBox?.price} by ${v.buyBox?.seller?.name}`);
r = await seller('/api/vendor/offers', { method: 'POST', body: { variantId: v.id, mrp: 2999, price: 1749, stock: 4, sellerSku: 'MY-SKU-1', handlingDays: 3 } });
check(r.status === 201 && r.j.approvalStatus === 'pending', 'offer listed, pending review', r.j.approvalStatus ?? r.j.message);
const offerId = r.j.id;
r = await seller('/api/vendor/offers', { method: 'POST', body: { variantId: v.id, mrp: 2999, price: 1749, stock: 4 } });
check(r.status === 400, 'listing the same item twice refused', r.j.message);
r = await seller('/api/vendor/products');
check(r.j.items.some((o) => o.id === offerId && o.product.createdByVendor !== vid), 'appears in seller listings (price/stock only, no Edit product)');
let pub = (await seller(`/api/catalog/products/${p.slug}`)).j.variants[0];
const before = [pub.buyBox, ...pub.otherOffers].some((o) => o.offerId === offerId);
check(!before, 'not visible to shoppers before approval');
await admin(`/api/admin/catalog/offers/${offerId}/approval`, { method: 'PUT', body: { status: 'approved' } });
pub = (await seller(`/api/catalog/products/${p.slug}`)).j.variants[0];
const mine = [pub.buyBox, ...pub.otherOffers].find((o) => o.offerId === offerId);
check(!!mine, 'visible to shoppers after admin approval', mine ? `${mine.seller?.name} ₹${mine.price} (${pub.buyBox.offerId === offerId ? 'best offer' : 'other offer'})` : '');
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
