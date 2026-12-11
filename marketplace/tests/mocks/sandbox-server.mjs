// Local sandbox emulator for third-party APIs, used ONLY in development and tests.
// It imitates the parts of Razorpay, Shiprocket, iThink Logistics and Google token verification that the
// API calls, so payment, refund, webhook, courier booking, tracking, label and Google sign-in flows can be
// tested end to end without real accounts, real money or real parcels.
//
// Also an SMTP catcher on 127.0.0.1:2525 (SMTP_HOST=127.0.0.1, SMTP_PORT=2525) that keeps emails in memory.
// Also a minimal OpenSearch stand-in at /opensearch for testing the search re-index (not query ranking).
//
// Start:  node tests/mocks/sandbox-server.mjs        (listens on 127.0.0.1:4010 only)
// Point the API at it in apps/api/.env (development only; production refuses these overrides):
//   RAZORPAY_API_BASE=http://127.0.0.1:4010/razorpay/v1
//   SHIPROCKET_API_BASE=http://127.0.0.1:4010/shiprocket/v1/external
//   ITHINK_API_BASE=http://127.0.0.1:4010/ithink/api_v3
//   GOOGLE_TOKENINFO_URL=http://127.0.0.1:4010/google/tokeninfo
//
// Test-only control endpoints (under /_control) let a test "pay" a Razorpay order, read the call log and
// mint Google ID tokens. Nothing here talks to the internet.
import http from 'http';
import net from 'net';
import crypto from 'crypto';

const PORT = Number(process.env.SANDBOX_PORT ?? 4010);
const id = (p) => `${p}_${crypto.randomBytes(7).toString('hex')}`;
const calls = [];
const rzp = { orders: new Map(), payments: new Map(), refunds: new Map() };
const ship = { orders: new Map(), awbs: new Map() };
const googleTokens = new Map();
const os = { indices: new Map(), failSearch: true }; // OpenSearch stand-in: index name -> Map(id -> doc)
const mails = []; // messages received by the SMTP catcher
let awbSeq = Math.floor(Date.now() / 1000) % 1_000_000_000; // unique across restarts, like real AWBs

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const readBody = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => resolve(s)); });

function razorpay(req, res, path, body, url) {
  const auth = req.headers.authorization ?? '';
  const [key] = Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString().split(':');
  if (!auth.startsWith('Basic ') || !key?.startsWith('rzp_test_')) return send(res, 401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Sandbox accepts rzp_test_ keys only' } });
  let m;
  if (req.method === 'GET' && path === '/payments') return send(res, 200, { entity: 'collection', count: 0, items: [] });
  if (req.method === 'POST' && path === '/orders') {
    if (!Number.isInteger(body.amount) || body.amount < 100) return send(res, 400, { error: { description: 'The amount must be atleast INR 1.00' } });
    const o = { id: id('order'), entity: 'order', amount: body.amount, amount_paid: 0, currency: body.currency ?? 'INR', receipt: body.receipt, notes: body.notes ?? {}, status: 'created', created_at: Math.floor(Date.now() / 1000) };
    rzp.orders.set(o.id, o); return send(res, 200, o);
  }
  if (req.method === 'GET' && (m = path.match(/^\/payments\/([\w]+)$/))) {
    const p = rzp.payments.get(m[1]); return p ? send(res, 200, p) : send(res, 400, { error: { description: 'The id provided does not exist' } });
  }
  if (req.method === 'POST' && (m = path.match(/^\/payments\/([\w]+)\/refund$/))) {
    const p = rzp.payments.get(m[1]);
    if (!p || p.status !== 'captured') return send(res, 400, { error: { description: 'Payment is not captured' } });
    const amount = body.amount ?? p.amount - p.amount_refunded;
    if (amount > p.amount - p.amount_refunded) return send(res, 400, { error: { description: 'The refund amount provided is greater than amount captured' } });
    p.amount_refunded += amount; p.refund_status = p.amount_refunded === p.amount ? 'full' : 'partial';
    const r = { id: id('rfnd'), entity: 'refund', amount, payment_id: p.id, notes: body.notes ?? {}, status: 'processed', speed_processed: 'normal' };
    rzp.refunds.set(r.id, r); return send(res, 200, r);
  }
  void url; return send(res, 404, { error: { description: `Sandbox: unknown Razorpay route ${req.method} ${path}` } });
}

function shiprocket(req, res, path, body, url) {
  let m;
  if (path === '/auth/login') return body.email && body.password ? send(res, 200, { token: id('srtoken') }) : send(res, 401, { message: 'Invalid credentials' });
  if (!/^Bearer srtoken_/.test(req.headers.authorization ?? '')) return send(res, 401, { message: 'Token missing' });
  if (path === '/settings/company/pickup') return send(res, 200, { data: { shipping_address: [{ pickup_location: 'Primary', pin_code: '500001', status: 2 }, { pickup_location: 'Home-1', pin_code: '600001', status: 2 }] } });
  if (path === '/courier/serviceability/') {
    const pin = url.searchParams.get('delivery_postcode');
    if (pin === '999999') return send(res, 200, { status: 404, data: { available_courier_companies: [] } });
    return send(res, 200, { status: 200, data: { available_courier_companies: [
      { courier_company_id: 10, courier_name: 'Sandbox Express', freight_charge: 62, cod_charges: url.searchParams.get('cod') === '1' ? 35 : 0, rate: 97, estimated_delivery_days: '3', cod: 1 },
      { courier_company_id: 11, courier_name: 'Sandbox Surface', freight_charge: 48, cod_charges: url.searchParams.get('cod') === '1' ? 30 : 0, rate: 78, estimated_delivery_days: '6', cod: 1 },
    ] } });
  }
  if (path === '/orders/create/adhoc') {
    if (!body.order_id || !body.billing_pincode || !body.order_items?.length) return send(res, 422, { message: 'Validation failed' });
    const o = { order_id: 900000 + ship.orders.size + 1, shipment_id: 800000 + ship.orders.size + 1, status: 'NEW', body };
    ship.orders.set(String(o.shipment_id), o); return send(res, 200, { order_id: o.order_id, shipment_id: o.shipment_id, status: 'NEW' });
  }
  if (path === '/courier/assign/awb') {
    const o = ship.orders.get(String(body.shipment_id)); if (!o) return send(res, 400, { message: 'Invalid shipment' });
    const awb = `SR${++awbSeq}`; o.awb = awb; ship.awbs.set(awb, { provider: 'shiprocket', o, t0: Date.now() - 2 * 86400_000 });
    const cid = Number(body.courier_id ?? 10);
    return send(res, 200, { awb_assign_status: 1, response: { data: { awb_code: awb, courier_company_id: cid, courier_name: cid === 11 ? 'Sandbox Surface' : 'Sandbox Express' } } });
  }
  if (path === '/courier/generate/pickup') return send(res, 200, { pickup_status: 1, response: { pickup_scheduled_date: new Date().toISOString() } });
  if (path === '/courier/generate/label') return send(res, 200, { label_created: 1, label_url: `http://127.0.0.1:${PORT}/labels/sr-${body.shipment_id?.[0]}.pdf` });
  if ((m = path.match(/^\/courier\/track\/awb\/(\w+)$/))) {
    if (!ship.awbs.has(m[1])) return send(res, 200, { tracking_data: { track_status: 0, shipment_track_activities: [] } });
    const t0 = ship.awbs.get(m[1]).t0; // fixed per AWB, like a real courier's scan history
    return send(res, 200, { tracking_data: { track_status: 1, shipment_track_activities: [
      { date: new Date(t0).toISOString(), activity: 'Shipment Picked Up', location: 'Hyderabad', 'sr-status-label': 'PICKED UP' },
      { date: new Date(t0 + 86400_000).toISOString(), activity: 'In Transit - Reached hub', location: 'Bengaluru Hub', 'sr-status-label': 'IN TRANSIT' },
    ] } });
  }
  if (path === '/orders/cancel' || path === '/orders/cancel/shipment/awbs') return send(res, 200, { status: 200, message: 'Cancelled' });
  return send(res, 404, { message: `Sandbox: unknown Shiprocket route ${path}` });
}

function ithink(req, res, path, body) {
  const d = body?.data ?? {};
  if (!d.access_token || !d.secret_key) return send(res, 200, { status: 'error', html_message: 'Invalid access token' });
  if (path === '/rate/check.json') return send(res, 200, { status: 'success', data: [
    { logistic_name: 'Sandbox Delhivery', rate: 71, cod_charges: d.payment_method === 'cod' ? 32 : 0, delivery_tat: '4', cod: 'Y' },
  ] });
  if (path === '/order/add.json') {
    const s = d.shipments?.[0]; if (!s?.order || !s?.pin) return send(res, 200, { status: 'error', html_message: 'Shipment data missing' });
    const awb = `IT${s.order_type === 'reverse' ? 'R' : ''}${++awbSeq}`; ship.awbs.set(awb, { provider: 'ithink', s, t0: Date.now() - 86400_000 });
    return send(res, 200, { status: 'success', data: { 1: { status: 'Success', waybill: awb, refnum: s.order, logistic_name: 'Sandbox Delhivery', remark: '' } } });
  }
  if (path === '/shipping/label.json') return send(res, 200, { status: 'success', file_name: `http://127.0.0.1:${PORT}/labels/it-${d.awb_numbers}.pdf` });
  if (path === '/order/track.json') {
    const awb = d.awb_number_list; const t0 = ship.awbs.get(awb)?.t0 ?? Date.now();
    return send(res, 200, { status: 'success', data: { [awb]: ship.awbs.has(awb) ? { scan_details: [
      { status: 'Manifested', scan_location: 'Hyderabad', status_date_time: new Date(t0).toISOString() },
      { status: 'Out For Delivery', scan_location: 'Chennai', status_date_time: new Date(t0 + 80_000_000).toISOString() },
    ] } : { scan_details: [] } } });
  }
  if (path === '/order/cancel.json') return send(res, 200, { status: 'success', data: { 1: { status: 'Success' } } });
  if (path === '/warehouse/get.json') return send(res, 200, { status: 'success', data: [
    { id: '1', company_name: 'Home-1 (sandbox)', pincode: '500001' }, { id: '1002', company_name: 'Returns desk (sandbox)', pincode: '500001' }] });
  if (path === '/pincode/check.json') return send(res, 200, /^[1-8]\d{5}$/.test(String(d.pincode ?? ''))
    ? { status: 'success', data: { [d.pincode]: { 'Sandbox Delhivery': { prepaid: 'Y', cod: 'Y', pickup: 'Y' } } } } : { status: 'success', data: {} });
  if (path === '/shipping/manifest.json') return send(res, 200, { status: 'success', file_name: `http://127.0.0.1:${PORT}/labels/manifest-${d.awb_numbers}.pdf` });
  if (path === '/ndr/reattempt.json') return send(res, 200, ship.awbs.has(d.awb_number) ? { status: 'success', message: 'Re-attempt request accepted' } : { status: 'error', message: 'AWB not found' });
  return send(res, 200, { status: 'error', html_message: `Sandbox: unknown iThink route ${path}` });
}

// Minimal OpenSearch stand-in: enough for index creation, bulk/index/delete and recording documents.
// _search answers 503 so the API's automatic fallback to MySQL is exercised. It does not imitate ranking.
function opensearch(req, res, path, raw) {
  const parts = path.split('/').filter(Boolean);
  if (req.method === 'HEAD' && parts.length === 1) { res.writeHead(os.indices.has(parts[0]) ? 200 : 404); return res.end(); }
  if (req.method === 'PUT' && parts.length === 1) { os.indices.set(parts[0], new Map()); return send(res, 200, { acknowledged: true, index: parts[0] }); }
  if (req.method === 'POST' && parts[0] === '_bulk') {
    const lines = raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)); const items = [];
    for (let i = 0; i < lines.length; i++) {
      const [op, meta] = Object.entries(lines[i])[0];
      const idx = os.indices.get(meta._index) ?? os.indices.set(meta._index, new Map()).get(meta._index);
      if (op === 'index') { idx.set(meta._id, lines[++i]); items.push({ index: { _id: meta._id, status: 201 } }); }
      else if (op === 'delete') { const had = idx.delete(meta._id); items.push({ delete: { _id: meta._id, status: had ? 200 : 404 } }); }
    }
    return send(res, 200, { took: 1, errors: false, items });
  }
  if (parts[1] === '_doc' && req.method === 'DELETE') { const had = os.indices.get(parts[0])?.delete(parts[2]); return send(res, had ? 200 : 404, { result: had ? 'deleted' : 'not_found' }); }
  if (parts[1] === '_doc') { os.indices.get(parts[0])?.set(parts[2], JSON.parse(raw)); return send(res, 201, { result: 'created' }); }
  if (parts[1] === '_search') return os.failSearch ? send(res, 503, { error: 'sandbox: search engine unavailable' }) : send(res, 200, { hits: { total: { value: 0 }, hits: [] } });
  return send(res, 404, { error: 'unknown opensearch route' });
}

function google(_req, res, url) {
  const claims = googleTokens.get(url.searchParams.get('id_token') ?? '');
  return claims ? send(res, 200, claims) : send(res, 400, { error: 'invalid_token', error_description: 'Invalid Value' });
}

// Test control: pay a Razorpay order (as Checkout would), mint Google tokens, inspect calls.
function control(req, res, path, body) {
  if (path === '/razorpay/pay') {
    const o = rzp.orders.get(body.order_id); if (!o) return send(res, 404, { error: 'unknown order' });
    const p = { id: id('pay'), entity: 'payment', amount: body.amount ?? o.amount, currency: 'INR', status: body.fail ? 'failed' : 'captured', order_id: o.id,
      method: 'upi', amount_refunded: 0, refund_status: null, notes: o.notes, error_description: body.fail ? 'Payment declined by sandbox' : null };
    rzp.payments.set(p.id, p); if (!body.fail) { o.status = 'paid'; o.amount_paid = p.amount; }
    return send(res, 200, p);
  }
  if (path === '/google/token') { const t = id('gtok'); googleTokens.set(t, body); return send(res, 200, { id_token: t }); }
  if (path === '/calls') return send(res, 200, calls.slice(-500));
  if (path === '/mail') return send(res, 200, mails.filter((x) => !body.to || x.to.includes(String(body.to).toLowerCase())).slice(-50));
  if (path === '/opensearch/docs') { const idx = os.indices.get(body.index); return send(res, 200, idx ? Object.fromEntries(idx) : null); }
  if (path === '/opensearch/seed') { const idx = os.indices.get(body.index) ?? os.indices.set(body.index, new Map()).get(body.index); idx.set(String(body.id), body.doc); return send(res, 200, { ok: true }); }
  if (path === '/reset') { calls.length = 0; return send(res, 200, { ok: true }); }
  return send(res, 404, { error: 'unknown control route' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const raw = await readBody(req);
  let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  const p = url.pathname;
  if (!p.startsWith('/_control')) calls.push({ at: new Date().toISOString(), method: req.method, path: p, body: JSON.stringify(body).replace(/"(password|secret_key|access_token)":"[^"]*"/g, '"$1":"***"').slice(0, 2000) });
  try {
    if (p.startsWith('/razorpay/v1')) return razorpay(req, res, p.slice('/razorpay/v1'.length), body, url);
    if (p.startsWith('/shiprocket/v1/external')) return shiprocket(req, res, p.slice('/shiprocket/v1/external'.length), body, url);
    if (p.startsWith('/ithink/api_v3')) return ithink(req, res, p.slice('/ithink/api_v3'.length), body);
    if (p === '/google/tokeninfo') return google(req, res, url);
    if (p.startsWith('/opensearch')) return opensearch(req, res, p.slice('/opensearch'.length), raw);
    if (p.startsWith('/labels/')) return send(res, 200, '%PDF-1.4\n% sandbox shipping label\n%%EOF\n', 'application/pdf');
    if (p.startsWith('/_control')) return control(req, res, p.slice('/_control'.length), body);
    if (p === '/health') return send(res, 200, { ok: true, sandbox: true });
    return send(res, 404, { error: 'not found' });
  } catch (e) { return send(res, 500, { error: String(e) }); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`Sandbox emulator on http://127.0.0.1:${PORT}`));

// ── SMTP catcher (127.0.0.1:2525): accepts mail like a real server, keeps it in memory, sends nothing on. ──
const SMTP_PORT = Number(process.env.SANDBOX_SMTP_PORT ?? 2525);
const qp = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
net.createServer((sock) => {
  let state = 'cmd', data = '', from = '', to = [], user = '', buf = '';
  const w = (s) => sock.write(s + '\r\n');
  w('220 sandbox-smtp ESMTP ready');
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8'); let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (state === 'data') {
        if (line === '.') {
          const subject = (data.match(/^Subject: (.*)$/m) ?? [])[1] ?? '';
          mails.push({ at: new Date().toISOString(), from, to: to.map((x) => x.toLowerCase()), user, subject, body: qp(data) });
          state = 'cmd'; data = ''; w('250 OK queued as sandbox');
        } else data += (line.startsWith('..') ? line.slice(1) : line) + '\n';
        continue;
      }
      if (state === 'login-user') { user = Buffer.from(line, 'base64').toString(); state = 'login-pass'; w('334 UGFzc3dvcmQ6'); continue; }
      if (state === 'login-pass') { state = 'cmd'; w('235 Authentication successful'); continue; }
      const up = line.toUpperCase();
      if (up.startsWith('EHLO') || up.startsWith('HELO')) sock.write('250-sandbox-smtp\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 SMTPUTF8\r\n');
      else if (up.startsWith('AUTH PLAIN')) { const p = line.split(' ')[2]; user = p ? Buffer.from(p, 'base64').toString().split('\0')[1] ?? '' : ''; w('235 Authentication successful'); }
      else if (up.startsWith('AUTH LOGIN')) { state = 'login-user'; w('334 VXNlcm5hbWU6'); }
      else if (up.startsWith('MAIL FROM')) { from = (line.match(/<([^>]*)>/) ?? [])[1] ?? ''; to = []; w('250 OK'); }
      else if (up.startsWith('RCPT TO')) { to.push((line.match(/<([^>]*)>/) ?? [])[1] ?? ''); w('250 OK'); }
      else if (up === 'DATA') { state = 'data'; w('354 End data with <CR><LF>.<CR><LF>'); }
      else if (up === 'QUIT') { w('221 Bye'); sock.end(); }
      else if (up === 'RSET' || up === 'NOOP') w('250 OK');
      else w('502 Command not implemented');
    }
  });
  sock.on('error', () => undefined);
}).listen(SMTP_PORT, '127.0.0.1', () => console.log(`Sandbox SMTP catcher on 127.0.0.1:${SMTP_PORT}`));
