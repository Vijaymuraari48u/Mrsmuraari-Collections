import { adminPassword, API } from '../_env.mjs';
const pw = adminPassword();
const r = await fetch(API + 'admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@mrsmuraari.local', password: pw }) });
const j = await r.json(); const token = j.accessToken ?? j.token ?? j.access_token;
console.log('login', r.status, token ? 'token ok' : JSON.stringify(j).slice(0, 200));
const H = { authorization: `Bearer ${token}` };
const eps = `admin/dashboard admin/orders admin/catalog/products admin/catalog/categories admin/catalog/brands catalog/attribute-options admin/coupons admin/customers
admin/reviews admin/vendors admin/vendors/settlements/all admin/vendors/tickets/all admin/affiliates admin/affiliates/analytics admin/affiliates/settings admin/affiliates/packages
admin/affiliates/commissions admin/affiliates/withdrawals admin/affiliates/package-requests admin/affiliates/announcements admin/suppliers admin/suppliers/orders/all
admin/shipping/ready-to-ship admin/shipping/shipments admin/shipping/ndr admin/shipping/providers admin/shipping/logs admin/content/blogs admin/content/announcements
admin/content/inquiries admin/content/redirects admin/content/settings admin/marketing/posts admin/marketing/unmarketed admin/marketing/platforms admin/marketing/insights
admin/marketing/backlinks admin/ai/usage admin/ai/conversations admin/reports/sales admin/reports/products admin/reports/sellers admin/voice-announcements admin/audit
admin/staff admin/roles admin/permissions admin/auth/me`.split(/\s+/).filter(Boolean);
let bad = 0;
for (const e of eps) {
  const res = await fetch(API + e, { headers: H }); const t = await res.text();
  if (!res.ok) { bad++; console.log('FAIL', res.status, e, t.slice(0, 220)); }
}
// first supplier: per-supplier tabs
const sup = await (await fetch(API + 'admin/suppliers', { headers: H })).json();
if (Array.isArray(sup) && sup[0]) for (const e of [`admin/suppliers/${sup[0].id}/products`, `admin/suppliers/${sup[0].id}/sync-runs`, `admin/suppliers/${sup[0].id}/logs`]) {
  const res = await fetch(API + e, { headers: H }); if (!res.ok) { bad++; console.log('FAIL', res.status, e, (await res.text()).slice(0, 220)); }
}
console.log(`${eps.length + 3} endpoints checked, ${bad} failed`);
process.exitCode = bad ? 1 : 0;
