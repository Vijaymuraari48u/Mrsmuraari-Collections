import { adminPassword, API } from '../_env.mjs';
const adminPw = adminPassword();
const stamp = Date.now().toString(36).slice(-5).toUpperCase();
let pass = 0, fail = 0;
const req = async (label, path, method = 'GET', body, headers = {}, expectFail = false) => {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (label) { const good = expectFail ? !r.ok : r.ok; good ? pass++ : fail++; console.log(good ? 'ok  ' : 'FAIL', r.status, label, !r.ok ? '→ ' + String(j?.message ?? t).slice(0, 150) : ''); }
  return j;
};
const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', '   ', label, extra); };
const A = { authorization: `Bearer ${(await req(null, 'admin/auth/login', 'POST', { email: 'admin@mrsmuraari.local', password: adminPw })).token}` };
const cfg = await req('read affiliate settings', 'admin/affiliates/settings', 'GET', null, A);
console.log('     settings:', JSON.stringify(cfg));
// stock for test orders
const master = await req(null, 'admin/catalog/products/1', 'GET', null, A);
const fp = master.variants[0].offers.find((o) => o.sellerType === 'FIRST_PARTY');
await req('top up test stock', `admin/catalog/offers/${fp.id}/stock`, 'PUT', { quantity: 50 }, A);

// 1. sign-up
const code1 = `AFF${stamp}`, code2 = `BFF${stamp}`;
const a1 = await req('affiliate 1 applies with own code', 'affiliate/apply', 'POST', { name: 'Kavya', email: `k.${stamp}@aff.test`, phone: '9100000001', password: 'AffTest12345', couponCode: code1, socialLink: 'https://instagram.com/kavya' });
check(a1.couponCode === code1 && a1.status === 'pending', 'code reserved, status pending', JSON.stringify(a1));
const a2 = await req('affiliate 2 applies', 'affiliate/apply', 'POST', { name: 'Ravi', email: `r.${stamp}@aff.test`, password: 'AffTest12345', couponCode: code2 });
await req('duplicate email rejected', 'affiliate/apply', 'POST', { name: 'X', email: `k.${stamp}@aff.test`, password: 'AffTest12345' }, {}, true);
await req('taken code rejected', 'affiliate/apply', 'POST', { name: 'X', email: `x.${stamp}@aff.test`, password: 'AffTest12345', couponCode: code1 }, {}, true);
await req('weak password rejected', 'affiliate/apply', 'POST', { name: 'X', email: `y.${stamp}@aff.test`, password: '123' }, {}, true);
const login = async (email) => ({ authorization: `Bearer ${(await req(null, 'affiliate/auth/login', 'POST', { email, password: 'AffTest12345' })).token}` });
const K1 = await login(`k.${stamp}@aff.test`), K2 = await login(`r.${stamp}@aff.test`);
check(K1.authorization.length > 20, 'pending affiliate can sign in');
await req('affiliate cannot call admin API', 'admin/affiliates', 'GET', null, K1, true);

// 2. coupon inactive until approval
const cart0 = await req(null, 'cart');
await req(null, 'cart/items', 'POST', { offerId: fp.id, quantity: 1 }, { 'x-cart-token': cart0.token });
await req('pending affiliate coupon does not work', 'cart/coupon', 'POST', { code: code1 }, { 'x-cart-token': cart0.token }, true);
await req('admin approves affiliate 1', `admin/affiliates/${a1.id}`, 'PUT', { status: 'approved' }, A);
await req('admin approves affiliate 2', `admin/affiliates/${a2.id}`, 'PUT', { status: 'approved' }, A);
await req('affiliate 1 profile', 'affiliate/me', 'GET', null, K1);

// 3. orders
const place = async (label, setup, email) => {
  const c = await req(null, 'cart'); const C = { 'x-cart-token': c.token };
  await req(null, 'cart/items', 'POST', { offerId: fp.id, quantity: 1 }, C);
  await setup(C);
  const p = await req(label, 'checkout/place', 'POST', { email, name: 'Aff Buyer', phone: '9876511111', paymentMethod: 'cod',
    address: { firstName: 'Aff', lastName: 'Buyer', addressLine: '9 Lake Road', city: 'Pune', state: 'Maharashtra', pincode: '411001', country: 'India', phone: '9876511111' } }, C);
  return p;
};
const o1 = await place('order with affiliate coupon', (C) => req('apply affiliate coupon', 'cart/coupon', 'POST', { code: code1 }, C), `buyer1.${stamp}@example.com`);
const o2 = await place('order via referral link (no coupon)', (C) => req('capture ?ref= referral', 'cart/referral', 'POST', { code: code1 }, C), `buyer2.${stamp}@example.com`);
const o3 = await place('order to be cancelled', (C) => req(null, 'cart/coupon', 'POST', { code: code1 }, C), `buyer3.${stamp}@example.com`);
const d1 = await req(null, `admin/orders/${o1.orderId}`, 'GET', null, A);
console.log(`     order1: subtotal ${d1.subtotal} discount ${d1.discountAmount} affiliateId ${d1.affiliateId} (expected ${a1.id})`);
const d2 = await req(null, `admin/orders/${o2.orderId}`, 'GET', null, A);
console.log(`     order2: discount ${d2.discountAmount} affiliateId ${d2.affiliateId}`);
check(d1.affiliateId === a1.id, 'coupon order credited to affiliate 1');
check(d2.affiliateId === a1.id, 'referral-link order credited to affiliate 1');

let dash = await req('affiliate 1 dashboard', 'affiliate/dashboard', 'GET', null, K1);
console.log('     dashboard:', JSON.stringify(dash).slice(0, 260));
const ord1 = await req('affiliate 1 orders', 'affiliate/orders', 'GET', null, K1);
const rows = ord1.items ?? ord1;
console.log('     orders seen:', rows.length, rows.map((r) => `${r.orderRef}:${r.status}:${r.commissionAmount}`).join(', '));
check(!JSON.stringify(rows).includes('9876511111') && !JSON.stringify(rows).includes('@example.com'), 'affiliate does not see buyer phone/email');
const ord2 = await req('affiliate 2 orders', 'affiliate/orders', 'GET', null, K2);
check((ord2.items ?? ord2).length === 0, 'affiliate 2 sees none of affiliate 1\'s orders');
await req('affiliate 2 cannot open affiliate 1\'s order', `affiliate/orders/${rows[0]?.id}`, 'GET', null, K2, true);

// 4. lifecycle
for (const o of [o1, o2]) {
  await req(null, `admin/orders/${o.orderId}/status`, 'PUT', { status: 'SHIPPED', courier: 'X', trackingNumber: 'T1' }, A);
  await req(`deliver ${o.orderNumber}`, `admin/orders/${o.orderId}/status`, 'PUT', { status: 'DELIVERED' }, A);
}
await req('cancel order 3', `admin/orders/${o3.orderId}/status`, 'PUT', { status: 'CANCELLED', note: 'test' }, A);
// Commission updates run in event handlers just after the status change returns: wait up to 5 s for them.
let cms = [];
for (let i = 0; i < 25; i++) {
  cms = (await req(null, `admin/affiliates/commissions?affiliateId=${a1.id}`, 'GET', null, A)).items;
  if (cms.filter((c) => c.status === 'verified').length === 2 && cms.some((c) => c.status === 'cancelled')) break;
  await new Promise((r) => setTimeout(r, 200));
}
console.log('     commissions:', cms.map((c) => `${c.orderRef}=${c.status} ₹${c.commissionAmount} on ₹${c.eligibleValue} @${c.commissionPct}%`).join(' | '));
check(cms.filter((c) => c.status === 'verified').length === 2, 'two delivered orders verified');
check(cms.some((c) => c.status === 'cancelled'), 'cancelled order commission marked cancelled');
const rel = await req('release matured commissions to wallet', 'admin/affiliates/release-wallet', 'POST', null, A);
console.log('     credited:', rel.credited);
let wallet = await req('affiliate 1 wallet', 'affiliate/wallet', 'GET', null, K1);
console.log('     wallet:', JSON.stringify(wallet).slice(0, 260));

// 5. withdrawals
await req('withdraw without payout details rejected', 'affiliate/wallet/withdraw', 'POST', { amount: 10 }, K1, true);
await req('add UPI payout details', 'affiliate/me', 'PUT', { payoutMethod: 'upi', upiId: 'kavya@okbank' }, K1);
await req('below minimum rejected', 'affiliate/wallet/withdraw', 'POST', { amount: 1 }, K1, true);
await req('above balance rejected', 'affiliate/wallet/withdraw', 'POST', { amount: 999999 }, K1, true);
const bal = Number(wallet.balance ?? wallet.available ?? 0);
const amt = Math.max(cfg.minWithdrawal, Math.floor(bal));
const w = await req(`withdraw ₹${amt}`, 'affiliate/wallet/withdraw', 'POST', { amount: amt }, K1, bal < cfg.minWithdrawal);
if (w?.id) {
  await req('admin marks withdrawal paid', `admin/affiliates/withdrawals/${w.id}/pay`, 'POST', { reference: 'UPI-SMOKE-1' }, A);
  await req('pay twice rejected', `admin/affiliates/withdrawals/${w.id}/pay`, 'POST', { reference: 'X' }, A, true);
}
wallet = await req('wallet after payout', 'affiliate/wallet', 'GET', null, K1);
console.log('     wallet now:', JSON.stringify(wallet).slice(0, 200));

// 6. suspension
await req('admin suspends affiliate 1', `admin/affiliates/${a1.id}`, 'PUT', { status: 'suspended' }, A);
const c9 = await req(null, 'cart'); await req(null, 'cart/items', 'POST', { offerId: fp.id, quantity: 1 }, { 'x-cart-token': c9.token });
await req('suspended affiliate coupon stops working', 'cart/coupon', 'POST', { code: code1 }, { 'x-cart-token': c9.token }, true);
await req('suspended affiliate cannot withdraw', 'affiliate/wallet/withdraw', 'POST', { amount: cfg.minWithdrawal }, K1, true);
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
