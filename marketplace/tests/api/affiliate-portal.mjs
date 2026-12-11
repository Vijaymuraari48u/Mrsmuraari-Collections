import { adminPassword, WEB } from '../_env.mjs';
const adminPw = adminPassword();
let pass = 0, fail = 0;
const check = (ok, label, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', label, extra); };
const browser = () => {
  const jar = {};
  const f = async (path, { method = 'GET', body, form } = {}) => {
    const headers = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body) headers['content-type'] = 'application/json';
    const r = await fetch(WEB + path, { method, redirect: 'manual', headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); jar[k] = v.join('='); }
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, j, t, loc: r.headers.get('location') };
  };
  return { f, jar };
};
const stamp = Date.now().toString(36).slice(-5).toUpperCase();
const aff = browser(), admin = browser();

const anon = await browser().f('/affiliate/dashboard');
check([307, 308].includes(anon.status) && String(anon.loc).includes('/affiliate/login'), 'signed-out affiliate page redirects to login', anon.loc);
for (const p of ['/affiliate/login', '/affiliate/apply']) { const r = await browser().f(p); check(r.status === 200, `public page ${p}`, r.status); }

const email = `portal.${stamp.toLowerCase()}@aff.test`, code = `PORT${stamp}`;
let r = await aff.f('/api/affiliate/apply', { method: 'POST', body: { name: 'Meera Nair', email, phone: '9100000077', password: 'AffTest12345', couponCode: code } });
check(r.status === 201 && r.j.couponCode === code, 'apply via web proxy', r.status);
r = await aff.f('/api/affiliate/auth/login', { method: 'POST', body: { email, password: 'AffTest12345' } });
check(r.status === 201 && !!aff.jar.mm_affiliate, 'login sets httpOnly affiliate cookie');
const me = (await aff.f('/api/affiliate/me')).j;
check(!!me.referralLink && me.referralLink.endsWith(`ref=${code}`) && 'photoUrl' in me, 'profile has referral link and photoUrl', me.referralLink);
check(!('passwordHash' in me), 'profile does not leak password hash');
let page = await aff.f('/affiliate/dashboard');
check(page.status === 200 && page.t.includes('being reviewed'), 'dashboard shows pending banner', page.status);

await admin.f('/api/admin/auth/login', { method: 'POST', body: { email: 'admin@mrsmuraari.local', password: adminPw } });
r = await admin.f(`/api/admin/affiliates/${me.id}`, { method: 'PUT', body: { status: 'approved' } });
check(r.status === 200, 'admin approves affiliate', r.status);
for (const p of ['/affiliate/dashboard', '/affiliate/orders', '/affiliate/wallet', '/affiliate/packages', '/affiliate/announcements', '/affiliate/profile']) {
  const x = await aff.f(p); check(x.status === 200, `page ${p}`, x.status);
}
page = await aff.f('/affiliate/dashboard');
check(!page.t.includes('being reviewed'), 'pending banner gone after approval');

// referral link landing (what HeaderClient does in the browser)
const shopper = browser();
await shopper.f('/api/cart');
r = await shopper.f('/api/cart/referral', { method: 'POST', body: { code } });
check(r.j.accepted === true, 'storefront accepts the affiliate referral code', JSON.stringify(r.j));
const cart = (await shopper.f('/api/cart')).j;
check(JSON.stringify(cart).includes(code), 'shopper cart now carries the affiliate coupon');

// payout details
r = await aff.f('/api/affiliate/me', { method: 'PUT', body: { payoutMethod: 'upi', upiId: 'bad upi' } });
check(r.status === 400, 'invalid UPI rejected', r.j.message);
r = await aff.f('/api/affiliate/me', { method: 'PUT', body: { payoutMethod: 'bank', bankHolder: 'Meera Nair', bankAccount: '123456789012', bankIfsc: 'SBIN0001234' } });
check(r.status === 200 && r.j.bankAccount === 'XXXX9012', 'bank payout saved and masked', r.j.bankAccount);
r = await aff.f('/api/affiliate/me', { method: 'PUT', body: { firstName: 'Meera', lastName: 'N', address: { line1: '1 Beach Rd', city: 'Kochi', state: 'Kerala', pinCode: '682001' } } });
check(r.status === 200 && r.j.name === 'Meera N', 'profile name/address saved', r.j.name);

// announcements
r = await admin.f('/api/admin/affiliates/announcements', { method: 'POST', body: { title: `Festive bonus ${stamp}`, message: 'Extra 2% this week', targetType: 'all' } });
check(r.status === 201, 'admin publishes announcement', r.status);
const annId = r.j.id;
let ann = (await aff.f('/api/affiliate/announcements')).j;
check(ann.some((a) => a.id === annId && a.read === false), 'affiliate sees it as unread');
await aff.f(`/api/affiliate/announcements/${annId}/read`, { method: 'POST' });
ann = (await aff.f('/api/affiliate/announcements')).j;
check(ann.some((a) => a.id === annId && a.read === true), 'marked read');

// manual package upgrade with screenshot
const pk = (await aff.f('/api/affiliate/packages')).j;
const paid = pk.find((p) => p.price > 0);
console.log('     plans:', pk.map((p) => `${p.key}:${p.pct}%:₹${p.price}`).join(' '));
if (paid) {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData(); fd.append('file', new Blob([png], { type: 'image/png' }), 'proof.png'); fd.append('package', paid.key); fd.append('paymentRef', `UPI${stamp}`);
  r = await aff.f('/api/affiliate/packages/proof', { method: 'POST', form: fd });
  check(r.status === 201, `upload payment proof for ${paid.name}`, r.status + ' ' + (r.j.message ?? ''));
  const reqs = (await aff.f('/api/affiliate/packages/requests')).j;
  check(reqs.length === 1, 'affiliate sees the upgrade request', reqs[0]?.status);
  r = await admin.f(`/api/admin/affiliates/package-requests/${reqs[0].id}/decide`, { method: 'POST', body: { approve: true } });
  check(r.status === 201, 'admin approves upgrade', r.status + ' ' + (r.j.message ?? ''));
  const me2 = (await aff.f('/api/affiliate/me')).j;
  check(me2.packageKey === paid.key && me2.rate === paid.pct, `plan now ${me2.packageKey} at ${me2.rate}%`);
}

// suspension banner + sign-out
await admin.f(`/api/admin/affiliates/${me.id}`, { method: 'PUT', body: { status: 'suspended' } });
page = await aff.f('/affiliate/dashboard');
check(page.t.includes('suspended'), 'dashboard shows suspended banner');
await aff.f('/api/session/logout?portal=affiliate', { method: 'POST' });
r = await aff.f('/affiliate/wallet');
check([307, 308].includes(r.status), 'after sign-out, affiliate pages redirect to login', r.status);
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
