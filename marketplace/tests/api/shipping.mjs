// Courier integration against the LOCAL sandbox emulator (Shiprocket + iThink): serviceability, rate
// comparison, booking, AWB, shipping label, tracking sync, courier webhooks, NDR, cancellation and rebooking.
// No real parcels are booked: the API is pointed at http://127.0.0.1:4010 in the dev .env only.
import { adminHeaders, call, check, devEnv, done, placeOrder, sandbox } from './_lib.mjs';

if (!/^http:\/\/127\.0\.0\.1/.test(devEnv('SHIPROCKET_API_BASE')) || !/^http:\/\/127\.0\.0\.1/.test(devEnv('ITHINK_API_BASE'))) throw new Error('Refusing: courier APIs must point at the local sandbox');
const A = await adminHeaders();
const order = async (id) => (await call(`admin/orders/${id}`, { headers: A })).j;
for (const code of ['shiprocket', 'ithink']) await call(`admin/shipping/providers/${code}`, { method: 'PUT', headers: A, body: { isActive: true } });
const prov = (await call('admin/shipping/providers', { headers: A })).j;
check(prov.every((p) => p.configured && p.isActive), 'both couriers show as configured (sandbox)', prov.map((p) => `${p.code}:${p.configured}`).join(' '));

// Checkout serviceability
const sv = await call('shipping/serviceability?pincode=500001&paymentMethod=cod');
check(sv.j.checked && sv.j.serviceable && sv.j.etaDays === 3, 'checkout PIN check: serviceable with delivery estimate', sv.j.message);
const ns = await call('shipping/serviceability?pincode=999999');
check(ns.j.checked && ns.j.serviceable === false, 'unserviceable PIN is reported', ns.j.message);
const badPin = await call('shipping/serviceability?pincode=12');
check(badPin.status === 400, 'invalid PIN rejected', badPin.status);

// Shiprocket: rates, book, label, track, webhook
const o1 = await placeOrder(A, { tag: 'ship1' });
const rates = (await call(`admin/shipping/orders/${o1.orderId}/rates`, { method: 'POST', headers: A })).j;
check(Array.isArray(rates) && rates.length === 3 && rates[0].total <= rates[2].total, 'rate comparison lists couriers from both providers, cheapest first', rates.map?.((r) => `${r.provider}/${r.courierName} ₹${r.total}`).join(', '));
const b1 = await call(`admin/shipping/orders/${o1.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'shiprocket', courierId: '11' } });
check(b1.ok && /^SR\d+$/.test(b1.j.awbNumber ?? '') && b1.j.courierName === 'Sandbox Surface', 'Shiprocket booking returns an AWB for the chosen courier', b1.ok ? `${b1.j.awbNumber} ${b1.j.courierName}` : b1.j);
check(!!b1.j.labelUrl, 'shipping label generated', b1.j.labelUrl);
const lbl = b1.j.labelUrl ? await fetch(b1.j.labelUrl) : null;
check(lbl?.ok && (lbl.headers.get('content-type') ?? '').includes('pdf'), 'label link opens a PDF', lbl?.status);
let d1 = await order(o1.orderId);
check(d1.status === 'SHIPPED' && d1.shipments?.[0]?.awbNumber === b1.j.awbNumber, 'order moves to SHIPPED and shows the AWB', `${d1.status} ${d1.shipments?.[0]?.awbNumber}`);
const dup = await call(`admin/shipping/orders/${o1.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'shiprocket' } });
check(dup.status === 400, 'booking the same order twice is refused', dup.j?.message);
const sy = await call(`admin/shipping/shipments/${b1.j.id}/sync`, { method: 'POST', headers: A });
check(sy.j.newEvents === 2, 'tracking sync stores courier scan events', sy.j);
const sy2 = await call(`admin/shipping/shipments/${b1.j.id}/sync`, { method: 'POST', headers: A });
check(sy2.j.newEvents === 0, 'repeat sync does not duplicate events', sy2.j);
const tok = devEnv('SHIPPING_WEBHOOK_TOKEN');
const wBad = await call('webhooks/shiprocket', { method: 'POST', headers: { 'x-api-key': 'wrong' }, body: { awb: b1.j.awbNumber, current_status: 'DELIVERED' } });
check(wBad.status === 401, 'courier webhook with a wrong token is rejected', wBad.status);
const wOk = await call('webhooks/shiprocket', { method: 'POST', headers: { 'x-api-key': tok }, body: { awb: b1.j.awbNumber, current_status: 'DELIVERED', current_timestamp: new Date().toISOString(), current_location: 'Chennai' } });
d1 = await order(o1.orderId);
check(wOk.ok && d1.status === 'DELIVERED', 'courier "delivered" webhook completes the order', d1.status);
const pub = await call('track', { method: 'POST', body: { orderNumber: o1.orderNumber, email: d1.guestEmail } });
check(pub.ok && pub.j.status === 'DELIVERED' && pub.j.shipments[0].events.length >= 3, 'customer order-tracking page shows the courier scans', pub.ok ? pub.j.shipments[0].events.map((e) => e.raw).join(' > ') : pub.status);
const pubBad = await call('track', { method: 'POST', body: { orderNumber: o1.orderNumber, email: 'someone.else@x.test' } });
check(pubBad.status === 404, 'tracking needs the order email (no leak to strangers)', pubBad.status);

// iThink: book, label, track, NDR, cancel, rebook
const o2 = await placeOrder(A, { tag: 'ship2' });
const b2 = await call(`admin/shipping/orders/${o2.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'ithink', courierId: 'Sandbox Delhivery' } });
check(b2.ok && /^IT\d+$/.test(b2.j.awbNumber ?? ''), 'iThink booking returns an AWB', b2.ok ? b2.j.awbNumber : b2.j);
check(!!b2.j.labelUrl && (await fetch(b2.j.labelUrl)).ok, 'iThink shipping label generated and downloadable', b2.j.labelUrl);
const sy3 = await call(`admin/shipping/shipments/${b2.j.id}/sync`, { method: 'POST', headers: A });
check(sy3.j.newEvents === 2 && (await order(o2.orderId)).status === 'OUT_FOR_DELIVERY', 'iThink tracking moves the order to OUT_FOR_DELIVERY', (await order(o2.orderId)).status);
await call(`webhooks/ithink?token=${tok}`, { method: 'POST', body: { awb_number: b2.j.awbNumber, status: 'Undelivered - customer not available', status_date_time: new Date(Date.now() + 60_000).toISOString() } });
const ndr = (await call('admin/shipping/ndr', { headers: A })).j;
check(ndr.some((s) => s.id === b2.j.id), 'failed delivery appears in the NDR list', ndr.length);
const cx = await call(`admin/shipping/shipments/${b2.j.id}/cancel`, { method: 'POST', headers: A, body: { reason: 'test cancel' } });
check(cx.ok && cx.j.isCancelled === true, 'shipment cancelled at the courier', cx.j.status);
const afterCx = await order(o2.orderId);
console.log('     order after cancelling an out-for-delivery shipment:', afterCx.status, '(left unchanged on purpose: the parcel was already moving)');

const o3 = await placeOrder(A, { tag: 'ship3' });
const b3 = await call(`admin/shipping/orders/${o3.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'ithink' } });
const cx3 = await call(`admin/shipping/shipments/${b3.j.id}/cancel`, { method: 'POST', headers: A, body: { reason: 'rebook test' } });
const back = await order(o3.orderId);
check(back.status === 'CONFIRMED' && back.history.some((h) => /ready to ship again/.test(h.notes ?? '')), 'cancelling a booked (not yet moving) shipment puts the order back to CONFIRMED', back.status);
const rb = await call(`admin/shipping/orders/${o3.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'shiprocket' } });
check(cx3.ok && rb.ok && rb.j.awbNumber !== b3.j.awbNumber, 'after cancelling, the order can be rebooked with another courier', rb.ok ? `${b3.j.awbNumber} → ${rb.j.awbNumber}` : rb.j);

const logs = (await call('admin/shipping/logs', { headers: A })).j;
check(logs.length > 0 && !JSON.stringify(logs.slice(0, 50)).includes(devEnv('SHIPROCKET_PASSWORD')), 'courier API calls are logged without the password', logs.length);
const lastLogin = logs.find((l) => l.providerCode === 'shiprocket' && l.operation === 'auth');
check(!!lastLogin && !/"token":"(?!\*\*\*)/.test(JSON.stringify(lastLogin)), 'the Shiprocket login token is hidden in the admin courier log', lastLogin ? 'masked' : 'no login entry');
const calls = await sandbox('/calls');
check(calls.some((c) => c.path.endsWith('/orders/create/adhoc')) && calls.some((c) => c.path.endsWith('/order/add.json')), 'sandbox received the booking calls');
done();
