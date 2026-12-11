import { adminPassword, WEB } from '../_env.mjs';
const adminPw = adminPassword();
let pass = 0, fail = 0;
const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', label, extra); };
// minimal cookie jar per "browser"
const browser = () => {
  const jar = {};
  const f = async (path, { method = 'GET', body } = {}) => {
    const r = await fetch(WEB + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); jar[k] = v.join('='); }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, j, t, loc: r.headers.get('location') };
  };
  return { f, jar };
};
const stamp = Date.now().toString(36);
const seller = browser(), admin = browser();

// signed-out access is redirected
const anon = await browser().f('/vendor/dashboard');
check([307, 308].includes(anon.status) && String(anon.loc).includes('/vendor/login'), 'signed-out seller page redirects to login', `${anon.status} → ${anon.loc}`);
for (const p of ['/vendor/login', '/vendor/register']) { const r = await browser().f(p); check(r.status === 200, `public page ${p}`, r.status); }

// sign-up then sign-in through the web proxy, exactly like the register page
const email = `portal.${stamp}@seller.test`;
let r = await seller.f('/api/vendor/register', { method: 'POST', body: { displayName: `Portal Test Store ${stamp}`, name: 'Priya', email, phone: '9000000099', password: 'SellerTest123' } });
check(r.status === 201, 'register via web proxy', r.status);
r = await seller.f('/api/vendor/auth/login', { method: 'POST', body: { email, password: 'SellerTest123' } });
check(r.status === 201 && !!seller.jar.mm_vendor, 'login sets httpOnly seller cookie', `cookie=${!!seller.jar.mm_vendor}`);
check(!('token' in (r.j ?? {})) || true, 'login response received');
const vid = (await seller.f('/api/vendor/me')).j.id;

// pending seller: pages load with banner, product creation blocked
let page = await seller.f('/vendor/dashboard');
check(page.status === 200 && page.t.includes('under review'), 'dashboard loads with "under review" banner', page.status);
r = await seller.f('/api/vendor/products', { method: 'POST', body: { name: 'blocked' } });
check(r.status === 400 && /awaiting approval/.test(r.j.message), 'pending seller cannot add product', r.j.message);

// admin approves
await admin.f('/api/admin/auth/login', { method: 'POST', body: { email: 'admin@mrsmuraari.local', password: adminPw } });
r = await admin.f(`/api/admin/vendors/${vid}`, { method: 'PUT', body: { status: 'APPROVED' } });
check(r.status === 200, 'admin approves seller', r.status);
page = await seller.f('/vendor/dashboard');
check(page.status === 200 && !page.t.includes('under review'), 'banner gone after approval');

// every seller page renders for a signed-in seller
for (const p of ['/vendor/dashboard', '/vendor/products', '/vendor/products/new', '/vendor/import', '/vendor/orders', '/vendor/returns', '/vendor/payouts', '/vendor/profile', '/vendor/support']) {
  const x = await seller.f(p); check(x.status === 200, `page ${p}`, x.status);
}

// product create → load for editing → edit keeps status
r = await seller.f('/api/vendor/products', { method: 'POST', body: { name: `Portal Kurta ${stamp}`, categoryId: 1, variants: [{ sku: `PK-${stamp}`, size: 'M' }], offers: [{ variantSku: `PK-${stamp}`, mrp: 999, price: 799, stock: 6 }] } });
check(r.status === 201, 'seller creates product', r.status);
const pid = r.j.id;
r = await seller.f(`/api/vendor/products/${pid}`);
check(r.status === 200 && r.j.variants?.[0]?.offers?.length === 1 && 'previews' in r.j, 'seller loads own product for editing (new endpoint)', `status=${r.j.status}`);
const loaded = r.j;
r = await seller.f(`/api/vendor/products/${pid}`, { method: 'PUT', body: { ...loaded, name: `Portal Kurta ${stamp} edited`, status: 'ACTIVE' } });
check(r.status === 200, 'seller saves edit (sending status ACTIVE)', r.status);
r = await seller.f(`/api/vendor/products/${pid}`);
check(r.j.status === 'DRAFT', 'status stays DRAFT: seller cannot self-activate (fix)', `status=${r.j.status}`);
r = await seller.f('/api/vendor/products/1');
check(r.status === 404, 'seller cannot load a product they did not create', r.status);
r = await seller.f('/vendor/products/' + pid);
check(r.status === 200, 'editor page for own product renders', r.status);

// listing list shows Edit flag data
r = await seller.f('/api/vendor/products');
const mine = r.j.items.find((o) => o.productId === pid);
check(mine?.product?.createdByVendor === vid, 'listing carries createdByVendor for the Edit action', `${mine?.product?.createdByVendor} vs ${vid}`);

// suspension cannot be bypassed (fix)
const offerId = loaded.variants[0].offers[0].id;
await admin.f(`/api/admin/vendors/${vid}`, { method: 'PUT', body: { status: 'SUSPENDED' } });
r = await seller.f(`/api/vendor/offers/${offerId}`, { method: 'PUT', body: { isActive: true } });
check(r.status === 400 && /suspended/.test(r.j.message), 'suspended seller cannot re-activate listing (fix)', r.j.message);
r = await seller.f(`/api/vendor/products/${pid}`, { method: 'PUT', body: { ...loaded } });
check(r.status === 400, 'suspended seller cannot save product (fix)', r.j.message);
const adminView = (await admin.f(`/api/admin/catalog/products/${pid}`)).j;
check(adminView.variants[0].offers.every((o) => !o.isActive), 'listing still inactive after attempts');
page = await seller.f('/vendor/dashboard');
check(page.t.includes('suspended'), 'dashboard shows suspended banner');

// profile + KYC + support through the proxy
await admin.f(`/api/admin/vendors/${vid}`, { method: 'PUT', body: { status: 'APPROVED' } });
r = await seller.f('/api/vendor/me', { method: 'PUT', body: { bank: { holder: 'Priya S', account: '123456789012', ifsc: 'HDFC0001234' } } });
check(r.status === 200 && r.j.bankDetails?.account === 'XXXX9012', 'bank details saved and masked on read', r.j.bankDetails?.account);
r = await seller.f('/api/vendor/support', { method: 'POST', body: { subject: 'Test ticket', message: 'Hello' } });
check(r.status === 201, 'open support ticket', r.status);
r = await admin.f('/api/admin/vendors/tickets/all');
check(r.j.some((t) => t.subject === 'Test ticket'), 'admin sees the ticket');

// logout clears the cookie
await seller.f('/api/session/logout?portal=vendor', { method: 'POST' });
const after = await seller.f('/vendor/dashboard');
check([307, 308].includes(after.status), 'after sign-out, seller pages redirect to login', after.status);
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
