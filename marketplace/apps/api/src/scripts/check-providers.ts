import 'dotenv/config';
import nodemailer from 'nodemailer';
import { assertSafeConfig, env } from '../config/env';

/**
 * Read-only connection check for the payment, email, courier and Google settings in this server's .env.
 * It never charges, refunds, books a courier or sends an email, and never prints a password, secret or token:
 *   Razorpay   – lists at most one payment (proves the key pair works; shows TEST or LIVE mode)
 *   SMTP       – connects, upgrades to TLS and logs in, then disconnects without sending
 *   Shiprocket – logs in and lists the pickup locations, checking SHIPROCKET_PICKUP_LOCATION exists
 *   Google     – checks the client ID format and lists the browser origins to authorise
 * Run: npm run check:providers -w apps/api   (after npm run build -w apps/api)
 */
type Result = { name: string; ok: boolean | null; detail: string };
const results: Result[] = [];
const add = (name: string, ok: boolean | null, detail: string) => results.push({ name, ok, detail });
const mask = (v: string) => (v ? `${v.slice(0, Math.min(4, Math.floor(v.length / 4)))}…(${v.length} chars)` : '(empty)');

async function razorpay() {
  const { keyId, keySecret, webhookSecret } = env.razorpay;
  if (!keyId || !keySecret) return add('Razorpay', null, 'not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET empty)');
  const mode = /^rzp_live_/i.test(keyId) ? 'LIVE' : /^rzp_test_/i.test(keyId) ? 'TEST' : 'unknown';
  const r = await fetch(`${env.razorpay.apiBase}/payments?count=1`, { headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}` } }).catch((e: Error) => e);
  if (r instanceof Error) return add('Razorpay', false, `${mode} keys; could not reach Razorpay: ${r.message}`);
  add('Razorpay', r.ok, `${mode} keys; key pair ${r.ok ? 'accepted' : `rejected (HTTP ${r.status})`}; webhook secret ${webhookSecret ? 'set' : 'MISSING'}; webhook URL to register in Razorpay (TEST mode dashboard): ${env.apiUrl}/api/webhooks/razorpay`);
}

async function smtp() {
  const s = env.smtp;
  if (!s.host) return add('SMTP', null, 'not configured (SMTP_HOST empty): emails are only logged');
  const t = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.port === 465, requireTLS: s.requireTls, auth: s.user ? { user: s.user, pass: s.pass } : undefined, connectionTimeout: 15000 });
  try {
    await t.verify();
    add('SMTP', true, `${s.host}:${s.port} ${s.port === 465 ? 'TLS' : s.requireTls ? 'STARTTLS' : 'no TLS (local catcher)'}; login ${s.user ? 'accepted' : 'not used'}; sender ${s.from}`);
  } catch (e) {
    add('SMTP', false, `${s.host}:${s.port}: ${(e as Error).message.replace(s.pass || '\u0000', '***')}`);
  } finally { t.close(); }
}

async function shiprocket() {
  const s = env.shiprocket;
  if (!s.email || !s.password) return add('Shiprocket', null, 'not configured (SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD empty)');
  const login = await fetch(`${s.apiBase}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: s.email, password: s.password }) }).catch((e: Error) => e);
  if (login instanceof Error) return add('Shiprocket', false, `could not reach Shiprocket: ${login.message}`);
  const token = login.ok ? ((await login.json()) as { token?: string }).token : undefined;
  if (!token) return add('Shiprocket', false, `login rejected (HTTP ${login.status}) for API user ${mask(s.email)}`);
  const pk = await fetch(`${s.apiBase}/settings/company/pickup`, { headers: { authorization: `Bearer ${token}` } });
  const list = pk.ok ? (((await pk.json()) as { data?: { shipping_address?: Array<{ pickup_location: string }> } }).data?.shipping_address ?? []).map((a) => a.pickup_location) : [];
  const found = list.includes(s.pickupLocation);
  const sandbox = s.apiBase !== 'https://apiv2.shiprocket.in/v1/external';
  const bookings = sandbox ? 'go to the local sandbox only' : env.shippingBookingAllowed('shiprocket') ? 'ALLOWED (real pickups will be created)' : 'blocked (safe for testing)';
  // Read-only price query (serviceability): proves the token works for courier calls. Creates nothing.
  let rates = 'rate check skipped (SHIPROCKET_PICKUP_PINCODE empty)';
  if (/^\d{6}$/.test(s.pickupPincode)) {
    const qs = new URLSearchParams({ pickup_postcode: s.pickupPincode, delivery_postcode: s.pickupPincode, cod: '0', weight: '0.5' });
    const r = await fetch(`${s.apiBase}/courier/serviceability/?${qs}`, { headers: { authorization: `Bearer ${token}` } }).catch((e: Error) => e);
    const n = r instanceof Error || !r.ok ? -1 : (((await r.json()) as { data?: { available_courier_companies?: unknown[] } }).data?.available_courier_companies ?? []).length;
    rates = n < 0 ? `rate check FAILED (${r instanceof Error ? r.message : 'HTTP ' + r.status})` : `rate check OK (${n} courier options from ${s.pickupPincode})`;
  }
  add('Shiprocket', found && !rates.includes('FAILED'), `login accepted; pickup locations: ${list.join(', ') || '(none)'}; SHIPROCKET_PICKUP_LOCATION '${s.pickupLocation}' ${found ? 'found' : 'NOT found'}; ${rates}; real bookings on this server: ${bookings}`);
}

async function ithink() {
  const s = env.ithink;
  if (!s.accessToken || !s.secretKey) return add('iThink', null, 'not configured (ITHINK_ACCESS_TOKEN / ITHINK_SECRET_KEY empty)');
  // Read-only: lists registered warehouses (the same check the old site used). Never books anything.
  const r = await fetch(`${s.apiBase}/warehouse/get.json`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: { access_token: s.accessToken, secret_key: s.secretKey } }) }).catch((e: Error) => e);
  if (r instanceof Error) return add('iThink', false, `could not reach iThink: ${r.message}`);
  const j = (await r.json().catch(() => ({}))) as { status?: string; message?: string; html_message?: string; data?: unknown };
  if (!r.ok || String(j.status).toLowerCase() !== 'success') return add('iThink', false, `credentials rejected (HTTP ${r.status}): ${j.message ?? j.html_message ?? 'error'}`);
  const rows = (Array.isArray(j.data) ? j.data : Object.values(j.data ?? {})) as Array<Record<string, unknown>>;
  const ids = rows.map((w) => String(w.id ?? w.warehouse_id ?? ''));
  const pickupOk = !!s.pickupAddressId && ids.includes(s.pickupAddressId);
  const returnOk = !s.returnAddressId || ids.includes(s.returnAddressId);
  const sandbox = s.apiBase !== 'https://my.ithinklogistics.com/api_v3';
  const bookings = sandbox ? 'go to the local sandbox only' : env.shippingBookingAllowed('ithink') ? 'ALLOWED (real pickups will be created)' : 'blocked (safe for testing)';
  add('iThink', pickupOk && returnOk, `credentials accepted; ${rows.length} warehouse(s): ${rows.map((w) => `${w.id ?? w.warehouse_id} ${w.company_name ?? w.name ?? ''}`.trim()).join(', ') || '(none)'}; `
    + `ITHINK_PICKUP_ADDRESS_ID ${s.pickupAddressId ? (pickupOk ? 'found' : 'NOT found') : 'empty'}; return warehouse ${returnOk ? 'found' : 'NOT found'}; real bookings on this server: ${bookings}`);
}

function google() {
  const id = env.googleClientId;
  if (!id) return add('Google sign-in', null, 'not configured (GOOGLE_CLIENT_ID empty)');
  const ok = /^[\w-]+\.apps\.googleusercontent\.com$/.test(id);
  add('Google sign-in', ok ? null : false, `${ok ? 'client ID format OK' : 'client ID format looks wrong'}; cannot be verified without a browser. In Google Cloud Console → Credentials → this client, "Authorised JavaScript origins" must include ${env.webUrl}. NEXT_PUBLIC_GOOGLE_CLIENT_ID in the web app must be the same ID.`);
}

async function main() {
  console.log(`Provider check for APP_ENV=${env.appEnv} (NODE_ENV=${env.nodeEnv}). Nothing is charged, booked or sent.\n`);
  try { assertSafeConfig(); } catch (e) { console.error(`STOP: ${(e as Error).message}`); process.exit(2); }
  await razorpay(); await smtp(); await shiprocket(); await ithink(); google();
  for (const r of results) console.log(`${r.ok === true ? 'OK  ' : r.ok === false ? 'FAIL' : 'NOTE'}  ${r.name.padEnd(15)} ${r.detail}`);
  process.exitCode = results.some((r) => r.ok === false) ? 1 : 0;
}
main();
