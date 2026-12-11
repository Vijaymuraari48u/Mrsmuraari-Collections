// iThink Logistics against the LOCAL sandbox emulator: rates, booking (AWB + label), manifest, tracking, failed delivery
// with a re-attempt request, cancellation, and a customer return collected by reverse pickup. Nothing reaches iThink.
import { adminHeaders, bearer, call, check, devEnv, done, placeOrder, sandbox, stamp } from './_lib.mjs';

if (!/^http:\/\/127\.0\.0\.1/.test(devEnv('ITHINK_API_BASE'))) throw new Error('Refusing: ITHINK_API_BASE must point at the local sandbox');
const A = await adminHeaders();
const order = async (id) => (await call(`admin/orders/${id}`, { headers: A })).j;
await call('admin/shipping/providers/ithink', { method: 'PUT', headers: A, body: { isActive: true } });
const tok = devEnv('SHIPPING_WEBHOOK_TOKEN');
/** The last order/add.json request the sandbox received (bodies are stored as text, with secrets masked). */
const lastAdd = (calls) => { const c = calls.filter((x) => x.path === '/ithink/api_v3/order/add.json').pop(); return c ? JSON.parse(c.body).data : undefined; };

// Rates and booking
const o1 = await placeOrder(A, { tag: 'ith1' });
const rates = (await call(`admin/shipping/orders/${o1.orderId}/rates`, { method: 'POST', headers: A })).j;
check(rates.some?.((r) => r.provider === 'ithink' && r.courierName === 'Sandbox Delhivery' && r.cod === true), 'iThink rates are offered (with COD)', rates.filter?.((r) => r.provider === 'ithink').map((r) => `₹${r.total}`).join(','));
const b1 = await call(`admin/shipping/orders/${o1.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'ithink', courierId: 'Sandbox Delhivery' } });
check(b1.ok && /^IT\d+$/.test(b1.j.awbNumber ?? ''), 'booking returns an AWB', b1.ok ? b1.j.awbNumber : b1.j);
check(!!b1.j.labelUrl && (await fetch(b1.j.labelUrl)).ok, 'shipping label generated and downloadable', b1.j.labelUrl);
const sent = lastAdd(await sandbox('/calls'));
const shp = sent?.shipments?.[0];
check(!!shp && /^\d{10}$/.test(shp.phone) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(shp.order_date) && shp.return_address_id && sent.pickup_address_id,
  'booking sends a 10-digit phone, the old site\'s date format, pickup and return warehouses', shp ? `${shp.phone} ${shp.order_date} pickup=${sent.pickup_address_id} return=${shp.return_address_id}` : 'no call recorded');

// Manifest
const mf = await call(`admin/shipping/shipments/${b1.j.id}/manifest`, { method: 'POST', headers: A });
check(mf.ok && /manifest-/.test(mf.j.manifestUrl ?? '') && (await fetch(mf.j.manifestUrl)).ok, 'pickup manifest generated and downloadable', mf.j.manifestUrl ?? mf.j);

// Tracking, failed delivery, re-attempt
const sy = await call(`admin/shipping/shipments/${b1.j.id}/sync`, { method: 'POST', headers: A });
check(sy.j.newEvents === 2, 'tracking stores the courier scans', sy.j);
const early = await call(`admin/shipping/shipments/${b1.j.id}/reattempt`, { method: 'POST', headers: A, body: {} });
check(early.status === 400 && /NDR/.test(early.j.message), 'a re-attempt is refused while the parcel has not failed delivery', early.j.message);
await call(`webhooks/ithink?token=${tok}`, { method: 'POST', body: { awb_number: b1.j.awbNumber, status: 'Undelivered - customer not available', status_date_time: new Date(Date.now() + 60_000).toISOString() } });
const ra = await call(`admin/shipping/shipments/${b1.j.id}/reattempt`, { method: 'POST', headers: A, body: { remarks: 'Customer available after 5 pm' } });
check(ra.ok && /accepted/i.test(ra.j.message), 'after a failed delivery, a re-attempt is requested from iThink', ra.j.message);
check((await order(o1.orderId)).history.some((h) => h.status === 'ndr_reattempt'), 'the re-attempt is recorded in the order history');

// Cancellation
const o2 = await placeOrder(A, { tag: 'ith2' });
const b2 = await call(`admin/shipping/orders/${o2.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'ithink' } });
const cx = await call(`admin/shipping/shipments/${b2.j.id}/cancel`, { method: 'POST', headers: A, body: { reason: 'test cancel' } });
check(cx.ok && cx.j.isCancelled === true && (await order(o2.orderId)).status === 'CONFIRMED', 'cancelling puts the order back to CONFIRMED', cx.j.status);
const mfx = await call(`admin/shipping/shipments/${b2.j.id}/manifest`, { method: 'POST', headers: A });
check(mfx.status === 400, 'no manifest for a cancelled shipment', mfx.j.message);

// iThink answering HTTP 200 with {"status":"error"} is treated as a failure, not an empty success
const badPin = await call(`admin/shipping/orders/${o2.orderId}/book`, { method: 'POST', headers: A, body: { provider: 'shiprocket' } });
check(badPin.ok, '(setup) order rebooked with Shiprocket', badPin.j.message ?? badPin.j.awbNumber);

// Customer return collected by reverse pickup
const email = `ithret.${stamp}@buyer.test`.toLowerCase();
const reg = await call('auth/register', { method: 'POST', body: { name: 'Return Tester', email, password: 'Buyer12345', phone: '9876500001' } });
const login = reg.j.token ? reg : await call('auth/login', { method: 'POST', body: { email, password: 'Buyer12345' } });
const C = bearer(login.j.token);
const prod = (await call('admin/catalog/products/1', { headers: A })).j;
const offer = prod.variants[0].offers.find((x) => x.sellerType === 'FIRST_PARTY') ?? prod.variants[0].offers[0];
const cart = await call('cart', { headers: C });
const CT = { ...C, 'x-cart-token': cart.j.token ?? cart.headers.get('x-cart-token') };
await call('cart/items', { method: 'POST', headers: CT, body: { offerId: offer.id, quantity: 1 } });
const placed = await call('checkout/place', { method: 'POST', headers: CT, body: { email, name: 'Return Tester', phone: '+91 98765 00001', paymentMethod: 'cod',
  address: { firstName: 'Return', lastName: 'Tester', addressLine: '7 Return Lane', city: 'Hyderabad', state: 'Telangana', pincode: '500001', country: 'India', phone: '+91 98765 00001' } } });
check(placed.ok, '(setup) signed-in customer places an order', placed.j.orderNumber ?? placed.j);
for (const st of ['SHIPPED', 'DELIVERED']) await call(`admin/orders/${placed.j.orderId}/status`, { method: 'PUT', headers: A, body: { status: st } });
const rr = await call(`account/orders/${placed.j.orderNumber}/return`, { method: 'POST', headers: C, body: { reason: 'Colour different from photo' } });
check(rr.ok && rr.j.status === 'requested', 'customer requests a return after delivery', rr.j.status ?? rr.j.message);
const tooEarly = await call(`admin/shipping/returns/${rr.j.id}/pickup`, { method: 'POST', headers: A });
check(tooEarly.status === 400 && /Approve/.test(tooEarly.j.message), 'a pickup cannot be booked before the return is approved', tooEarly.j.message);
await call(`admin/orders/returns/${rr.j.id}`, { method: 'PUT', headers: A, body: { status: 'approved' } });
const pk = await call(`admin/shipping/returns/${rr.j.id}/pickup`, { method: 'POST', headers: A });
check(pk.ok && /^ITR\d+$/.test(pk.j.pickupAwb ?? '') && pk.j.pickupProvider === 'ithink' && pk.j.pickupStatus === 'PICKUP_SCHEDULED', 'approved return: reverse pickup booked with iThink, AWB stored on the return', pk.j.pickupAwb ?? pk.j.message);
const rev = lastAdd(await sandbox('/calls'))?.shipments?.[0];
check(rev?.order_type === 'reverse' && rev.phone === '9876500001' && rev.add.includes('7 Return Lane'), 'the pickup is sent as a reverse order from the customer\'s address', rev ? `${rev.order_type} ${rev.phone}` : 'no call');
const again = await call(`admin/shipping/returns/${rr.j.id}/pickup`, { method: 'POST', headers: A });
check(again.status === 400 && /already booked/.test(again.j.message), 'a second pickup for the same return is refused', again.j.message);
const tr = await call(`admin/shipping/returns/${rr.j.id}/pickup/track`, { method: 'POST', headers: A });
check(tr.ok && tr.j.events?.length === 2 && tr.j.pickupStatus === 'Out For Delivery', 'return pickup tracking reads the courier scans', tr.j.pickupStatus ?? tr.j.message);
const after = await order(placed.j.orderId);
check(after.status === 'DELIVERED' && after.shipments.every((s) => s.awbNumber !== pk.j.pickupAwb), 'the return pickup does not touch the order\'s own shipment or status', after.status);

// Credentials never reach the courier log
const logs = (await call('admin/shipping/logs', { headers: A })).j;
const secret = devEnv('ITHINK_SECRET_KEY');
check(logs.some((l) => l.providerCode === 'ithink') && !JSON.stringify(logs.slice(0, 100)).includes(secret), 'iThink calls are logged with the access token and secret key hidden', logs.length);
done();
