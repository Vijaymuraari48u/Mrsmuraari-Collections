// Small helpers shared by the newer API tests.
import fs from 'fs';
import { ADMIN_EMAIL, API, ROOT, adminPassword } from '../_env.mjs';

let pass = 0, fail = 0;
export const check = (ok, label, extra = '') => {
  ok ? pass++ : fail++;
  console.log(ok ? 'ok  ' : 'FAIL', label, extra === '' ? '' : typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 300));
};
export const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0; };
export const stamp = Date.now().toString(36).slice(-6).toUpperCase();
/** A made-up client address per test run, so anonymous per-IP limits (sign-up, login) don't trip across runs. */
export const testIp = `10.${(Date.now() >> 16) & 255}.${(Date.now() >> 8) & 255}.${Date.now() & 255}`;

export async function call(path, { method = 'GET', body, headers = {}, raw } = {}) {
  const h = { 'x-forwarded-for': testIp, ...headers };
  if (body !== undefined && !raw) h['content-type'] = 'application/json';
  const r = await fetch(API + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, ok: r.ok, j, t, headers: r.headers };
}
export const bearer = (token) => ({ authorization: `Bearer ${token}` });
export async function adminHeaders() {
  const r = await call('admin/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: adminPassword() } });
  if (!r.j?.token) throw new Error(`admin login failed ${r.status}`);
  return bearer(r.j.token);
}
/** Values from the LOCAL dev .env (sandbox secrets only). Never prints them. */
export function devEnv(name) {
  const m = fs.readFileSync(`${ROOT}/apps/api/.env`, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}
export const SANDBOX = process.env.MM_SANDBOX ?? 'http://127.0.0.1:4010';
export async function sandbox(path, body) {
  const r = await fetch(SANDBOX + '/_control' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

/** Puts one unit of a first-party offer of product `productId` in a fresh cart and places an order. */
export async function placeOrder(A, { paymentMethod = 'cod', productId = 1, tag = 'x', pincode = '500001' } = {}) {
  const prod = (await call(`admin/catalog/products/${productId}`, { headers: A })).j;
  const offer = prod.variants[0].offers.find((o) => o.sellerType === 'FIRST_PARTY') ?? prod.variants[0].offers[0];
  await call(`admin/catalog/offers/${offer.id}/stock`, { method: 'PUT', body: { quantity: 60 }, headers: A });
  const c = await call('cart');
  const C = { 'x-cart-token': c.j.token ?? c.headers.get('x-cart-token') };
  await call('cart/items', { method: 'POST', body: { offerId: offer.id, quantity: 1 }, headers: C });
  const r = await call('checkout/place', { method: 'POST', headers: C, body: { email: `${tag}.${stamp}@buyer.test`, name: 'Test Buyer', phone: '9876500000', paymentMethod,
    address: { firstName: 'Test', lastName: 'Buyer', addressLine: '1 Sandbox Road', city: 'Hyderabad', state: 'Telangana', pincode, country: 'India', phone: '9876500000' } } });
  if (!r.ok) throw new Error(`order failed ${r.status} ${JSON.stringify(r.j)}`);
  return r.j;
}
