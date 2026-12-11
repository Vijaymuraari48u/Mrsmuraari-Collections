import { adminPassword, API, WEB } from '../_env.mjs';
const pw = adminPassword();
const stamp = Date.now().toString(36);
let pass = 0, fail = 0;
const req = async (label, path, method = 'GET', body, headers = {}, expectFail = false) => {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  const good = expectFail ? !r.ok : r.ok; good ? pass++ : fail++;
  console.log(good ? 'ok  ' : 'FAIL', r.status, label, (!r.ok ? '→ ' + (j?.message ?? t).toString().slice(0, 160) : ''));
  return j;
};
const login = async (path, email, password) => (await req(`login ${email}`, path, 'POST', { email, password })).token;
const A = { authorization: `Bearer ${await login('admin/auth/login', 'admin@mrsmuraari.local', pw)}` };
const VPW = 'SellerTest123';

// 1. Two sellers register
const vA = await req('register seller A', 'vendor/register', 'POST', { displayName: `Smoke Silks ${stamp}`, name: 'Asha', email: `a.${stamp}@seller.test`, phone: '9000000001', password: VPW, gstin: '36ABCDE1234F1Z5', pan: 'ABCDE1234F' });
const vB = await req('register seller B', 'vendor/register', 'POST', { displayName: `Smoke Cottons ${stamp}`, name: 'Bala', email: `b.${stamp}@seller.test`, phone: '9000000002', password: VPW });
await req('reject bad GSTIN', 'vendor/register', 'POST', { displayName: 'X', name: 'X', email: `x.${stamp}@seller.test`, phone: '1', password: VPW, gstin: 'BAD' }, {}, true);
await req('reject duplicate email', 'vendor/register', 'POST', { displayName: 'Y', name: 'Y', email: `a.${stamp}@seller.test`, phone: '1', password: VPW }, {}, true);
const VA = { authorization: `Bearer ${await login('vendor/auth/login', `a.${stamp}@seller.test`, VPW)}` };
const VB = { authorization: `Bearer ${await login('vendor/auth/login', `b.${stamp}@seller.test`, VPW)}` };

// 2. Approval gate
const prodBody = { name: `Seller Handloom Saree ${stamp}`, categoryId: 1, description: '<p>Seller item</p>', variants: [{ sku: `SA-${stamp}`, size: 'Free', color: 'Blue' }], offers: [{ variantSku: `SA-${stamp}`, mrp: 1500, price: 1200, stock: 4 }] };
await req('pending seller cannot list product', 'vendor/products', 'POST', prodBody, VA, true);
await req('seller cannot call admin API', 'admin/orders', 'GET', null, VA, true);
await req('admin approves seller A', `admin/vendors/${vA.id}`, 'PUT', { status: 'APPROVED', commissionPct: 15 }, A);
await req('admin approves seller B', `admin/vendors/${vB.id}`, 'PUT', { status: 'APPROVED' }, A);

// 3. Listing
const { id: pid } = await req('seller A lists product', 'vendor/products', 'POST', prodBody, VA);
let p = await req('admin views seller product', `admin/catalog/products/${pid}`, 'GET', null, A);
console.log('     status', p.status, '| offer approval', p.variants[0].offers[0].approvalStatus);
const pub1 = await fetch(`${WEB}/product/${p.slug}`); console.log('     shop page before approval:', pub1.status);
await req('admin approves offer', `admin/catalog/offers/${p.variants[0].offers[0].id}/approval`, 'PUT', { status: 'approved' }, A);
p = await req('re-read product', `admin/catalog/products/${pid}`, 'GET', null, A);
const pub2 = await fetch(`${WEB}/product/${p.slug}`); console.log('     status', p.status, '| shop page after approval:', pub2.status);
await req('seller B cannot edit A\'s product', `vendor/products/${pid}`, 'PUT', { name: 'hijack' }, VB, true);
// seller B sells the existing first-party product (master catalogue)
const master = await req('read master product 1', 'admin/catalog/products/1', 'GET', null, A);
const offB = await req('seller B offers on master product', 'vendor/offers', 'POST', { variantId: master.variants[0].id, mrp: 2999, price: 1899, stock: 3 }, VB);
await req('seller B cannot offer twice', 'vendor/offers', 'POST', { variantId: master.variants[0].id, mrp: 2999, price: 1899, stock: 3 }, VB, true);
await req('seller B price > MRP rejected', `vendor/offers/${offB.id}`, 'PUT', { price: 5000 }, VB, true);
await req('seller A cannot edit B\'s offer', `vendor/offers/${offB.id}`, 'PUT', { price: 10 }, VA, true);
const list = await req('seller A product list', 'vendor/products', 'GET', null, VA);
console.log('     seller A sees', (list.items ?? list).length, 'product(s)');

// 4. Mixed customer order: seller A item + first-party item
const cart = await req('cart', 'cart');
const C = { 'x-cart-token': cart.token };
await req('add seller A item', 'cart/items', 'POST', { offerId: p.variants[0].offers[0].id, quantity: 1 }, C);
const fpOffer = master.variants[0].offers.find((o) => o.sellerType === 'FIRST_PARTY');
await req('add first-party item', 'cart/items', 'POST', { offerId: fpOffer.id, quantity: 1 }, C);
const placed = await req('place COD order', 'checkout/place', 'POST', { email: `buyer.${stamp}@example.com`, name: 'Vendor Buyer', phone: '9876500000', paymentMethod: 'cod',
  address: { firstName: 'Vendor', lastName: 'Buyer', addressLine: '5 Market Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001', country: 'India', phone: '9876500000' } }, C);
const order = await req('admin order detail', `admin/orders/${placed.orderId}`, 'GET', null, A);
console.log('     groups:', order.groups.map((g) => `${g.sellerType}${g.vendorId ? '#' + g.vendorId : ''}=${g.status}`).join(', '));

// 5. Seller fulfils
const vOrders = await req('seller A orders', 'vendor/orders', 'GET', null, VA);
const g = (vOrders.items ?? vOrders).find((x) => x.orderId === placed.orderId) ?? (vOrders.items ?? vOrders)[0];
console.log('     seller A sees order group', g?.id, '| customer phone visible:', JSON.stringify(g ?? {}).includes('9876500000'));
const bOrders = await req('seller B orders', 'vendor/orders', 'GET', null, VB);
console.log('     seller B sees', (bOrders.items ?? bOrders).length, 'order(s) (expected 0)');
await req('seller B cannot open A\'s order', `vendor/orders/${g.id}`, 'GET', null, VB, true);
await req('ship without AWB rejected', `vendor/orders/${g.id}/status`, 'PUT', { status: 'SHIPPED' }, VA, true);
await req('seller A packs', `vendor/orders/${g.id}/status`, 'PUT', { status: 'PACKED' }, VA);
await req('seller A ships', `vendor/orders/${g.id}/status`, 'PUT', { status: 'SHIPPED', courier: 'Test Express', awb: `AWB${stamp}` }, VA);
await req('admin ships first-party part + delivers', `admin/orders/${placed.orderId}/status`, 'PUT', { status: 'SHIPPED', courier: 'Own', trackingNumber: 'OWN1' }, A);
await req('admin marks delivered', `admin/orders/${placed.orderId}/status`, 'PUT', { status: 'DELIVERED' }, A);

// 6. Money
const com = await req('seller A commissions', 'vendor/commissions', 'GET', null, VA);
console.log('     commissions:', JSON.stringify((com.items ?? com).map?.((c) => ({ value: c.itemValue, commission: c.commission, net: c.netPayable, status: c.status })) ?? com).slice(0, 300));
const dash = await req('seller A dashboard', 'vendor/dashboard', 'GET', null, VA);
console.log('     dashboard:', JSON.stringify(dash).slice(0, 300));
const vd = await req('admin vendor detail', `admin/vendors/${vA.id}`, 'GET', null, A);
console.log('     finance:', JSON.stringify(vd.finance));
await req('settlement refused until the seller\'s KYC is verified', `admin/vendors/${vA.id}/settlements`, 'POST', null, A, true);

// 7. Suspension
await req('admin suspends seller B', `admin/vendors/${vB.id}`, 'PUT', { status: 'SUSPENDED' }, A);
const m2 = await req('re-read master product', 'admin/catalog/products/1', 'GET', null, A);
console.log('     seller B offer active after suspension:', m2.variants[0].offers.find((o) => o.id === offB.id)?.isActive);
await req('suspended seller cannot list', 'vendor/products', 'POST', { ...prodBody, name: 'blocked', variants: [{ sku: `SB-${stamp}` }], offers: [] }, VB, true);
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
