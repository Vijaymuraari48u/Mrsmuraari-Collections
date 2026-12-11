// Online payment (Razorpay) end to end against the LOCAL sandbox emulator: order creation, checkout
// signature check, webhooks (captured / failed / duplicate / bad signature / wrong amount), refunds.
// No real money: the sandbox only accepts rzp_test_ keys and never contacts Razorpay.
import crypto from 'crypto';
import { adminHeaders, call, check, devEnv, done, sandbox, stamp } from './_lib.mjs';

const secret = devEnv('RAZORPAY_KEY_SECRET'), hookSecret = devEnv('RAZORPAY_WEBHOOK_SECRET');
if (!devEnv('RAZORPAY_KEY_ID').startsWith('rzp_test_')) throw new Error('Refusing: RAZORPAY_KEY_ID must be a test key (rzp_test_...)');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest('hex');
const A = await adminHeaders();

const prod = (await call('admin/catalog/products/1', { headers: A })).j;
const offer = prod.variants[0].offers.find((o) => o.sellerType === 'FIRST_PARTY') ?? prod.variants[0].offers[0];
await call(`admin/catalog/offers/${offer.id}/stock`, { method: 'PUT', body: { quantity: 60 }, headers: A });

async function placeOnline(tag) {
  const c = await call('cart');
  const C = { 'x-cart-token': c.j.token ?? c.headers.get('x-cart-token') };
  await call('cart/items', { method: 'POST', body: { offerId: offer.id, quantity: 1 }, headers: C });
  const r = await call('checkout/place', { method: 'POST', headers: C, body: { email: `pay.${tag}.${stamp}@buyer.test`, name: 'Pay Tester', phone: '9876500000', paymentMethod: 'razorpay',
    address: { firstName: 'Pay', lastName: 'Tester', addressLine: '1 Sandbox Road', city: 'Hyderabad', state: 'Telangana', pincode: '500001', country: 'India', phone: '9876500000' } } });
  return r;
}
const order = async (id) => (await call(`admin/orders/${id}`, { headers: A })).j;
const hook = (event, extra = {}) => {
  const raw = JSON.stringify(event);
  return call('webhooks/razorpay', { method: 'POST', raw, headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac(hookSecret, raw), 'x-razorpay-event-id': `evt_${crypto.randomBytes(6).toString('hex')}`, ...extra } });
};

// 1. Checkout flow
const p1 = await placeOnline('a');
check(p1.ok && p1.j.razorpay?.orderId?.startsWith('order_'), 'online order creates a Razorpay (sandbox) order', p1.ok ? p1.j.razorpay.orderId : p1.j);
check(p1.j.razorpay?.key === 'rzp_test_localsandbox' && Number.isInteger(p1.j.razorpay?.amount), 'checkout gets the public test key and amount in paise', p1.j.razorpay?.amount);
let o1 = await order(p1.j.orderId);
check(o1.paymentStatus === 'PENDING' && o1.status === 'PENDING', 'order waits for payment', `${o1.status}/${o1.paymentStatus}`);
const pay1 = await sandbox('/razorpay/pay', { order_id: p1.j.razorpay.orderId });
const bad = await call('checkout/verify-payment', { method: 'POST', body: { razorpay_order_id: pay1.order_id, razorpay_payment_id: pay1.id, razorpay_signature: 'deadbeef' } });
check(bad.status === 400, 'forged checkout signature is rejected', bad.status);
o1 = await order(p1.j.orderId);
check(o1.paymentStatus === 'PENDING', 'order NOT marked paid after forged signature', o1.paymentStatus);
const sig = hmac(secret, `${pay1.order_id}|${pay1.id}`);
const ok = await call('checkout/verify-payment', { method: 'POST', body: { razorpay_order_id: pay1.order_id, razorpay_payment_id: pay1.id, razorpay_signature: sig } });
check(ok.ok && ok.j.next?.includes('/checkout/success/'), 'valid signature confirms payment', ok.status);
o1 = await order(p1.j.orderId);
check(o1.paymentStatus === 'PAID' && o1.status === 'CONFIRMED', 'order is PAID and CONFIRMED', `${o1.status}/${o1.paymentStatus}`);
const again = await call('checkout/verify-payment', { method: 'POST', body: { razorpay_order_id: pay1.order_id, razorpay_payment_id: pay1.id, razorpay_signature: sig } });
const o1b = await order(p1.j.orderId);
check(again.ok && o1b.history.filter((h) => h.status === 'paid').length === 1, 'repeating the callback is harmless (paid recorded once)');
const capHook = await hook({ event: 'payment.captured', payload: { payment: { entity: { id: pay1.id, order_id: pay1.order_id, amount: pay1.amount, status: 'captured' } } } });
check(capHook.ok && (await order(p1.j.orderId)).history.filter((h) => h.status === 'paid').length === 1, 'webhook after callback does not double-process');

// 2. Webhook-only capture (customer closed the browser before the callback)
const p2 = await placeOnline('b');
const pay2 = await sandbox('/razorpay/pay', { order_id: p2.j.razorpay.orderId });
const ev2 = { event: 'payment.captured', payload: { payment: { entity: { id: pay2.id, order_id: pay2.order_id, amount: pay2.amount, status: 'captured' } } } };
const forged = await call('webhooks/razorpay', { method: 'POST', raw: JSON.stringify(ev2), headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('wrong-secret', JSON.stringify(ev2)) } });
check(forged.status === 400 && (await order(p2.j.orderId)).paymentStatus === 'PENDING', 'webhook with a bad signature is rejected and changes nothing', forged.status);
const id2 = `evt_dup_${stamp}`;
const w1 = await hook(ev2, { 'x-razorpay-event-id': id2 });
check(w1.ok && (await order(p2.j.orderId)).paymentStatus === 'PAID', 'signed payment.captured webhook marks the order paid', w1.status);
const w2 = await hook(ev2, { 'x-razorpay-event-id': id2 });
check(w2.ok && w2.j.duplicate === true, 'the same webhook event delivered twice is processed once', JSON.stringify(w2.j));

// 3. Failed payment
const p3 = await placeOnline('c');
const pay3 = await sandbox('/razorpay/pay', { order_id: p3.j.razorpay.orderId, fail: true });
await hook({ event: 'payment.failed', payload: { payment: { entity: { id: pay3.id, order_id: pay3.order_id, amount: pay3.amount, status: 'failed', error_description: pay3.error_description } } } });
const o3 = await order(p3.j.orderId);
check(o3.paymentStatus === 'PENDING' && o3.payments[0].status === 'failed' && o3.history.some((h) => h.status === 'payment_failed'), 'payment.failed is recorded; order stays unpaid', `${o3.paymentStatus}/${o3.payments[0]?.status}`);

// 4. Amount mismatch (paid less than the order total)
const p4 = await placeOnline('d');
const pay4 = await sandbox('/razorpay/pay', { order_id: p4.j.razorpay.orderId, amount: 100 });
await hook({ event: 'payment.captured', payload: { payment: { entity: { id: pay4.id, order_id: pay4.order_id, amount: 100, status: 'captured' } } } });
const o4 = await order(p4.j.orderId);
check(o4.paymentStatus === 'PENDING' && o4.history.some((h) => h.status === 'payment_review'), 'underpaid order is NOT marked paid and is flagged for review', o4.paymentStatus);

// 5. Refunds through Razorpay (sandbox)
const total = Number(o1.totalAmount);
const r1 = await call(`admin/orders/${o1.id}/refund`, { method: 'POST', headers: A, body: { amount: 100, reason: 'Partial refund test' } });
let o1r = await order(o1.id);
const ref1 = o1r.refunds.find((r) => Number(r.amount) === 100);
check(r1.ok && ref1?.providerRefundId?.startsWith('rfnd_') && ref1.status === 'processed', 'partial refund is sent to Razorpay and processed', ref1 ? `${ref1.providerRefundId} ${ref1.status}` : r1.j);
await hook({ event: 'refund.processed', payload: { refund: { entity: { id: ref1.providerRefundId, status: 'processed', amount: 10000, payment_id: pay1.id } } } });
check((await order(o1.id)).refundStatus === 'Partial', 'webhook for a partial refund shows "Partial", not "Completed"', (await order(o1.id)).refundStatus);
const over = await call(`admin/orders/${o1.id}/refund`, { method: 'POST', headers: A, body: { amount: total, reason: 'Too much' } });
check(over.status === 400, 'refund above the remaining paid amount is refused', over.j?.message);
const rest = Math.round((total - 100) * 100) / 100;
const r2 = await call(`admin/orders/${o1.id}/refund`, { method: 'POST', headers: A, body: { amount: rest, reason: 'Rest of the refund' } });
o1r = await order(o1.id);
check(r2.ok && Number(o1r.refundAmount) === total, 'remaining amount refunded; total refunded equals amount paid', `${o1r.refundAmount} of ${total}`);
const ref2 = o1r.refunds.find((r) => Number(r.amount) === rest);
await hook({ event: 'refund.processed', payload: { refund: { entity: { id: ref2.providerRefundId, status: 'processed', amount: Math.round(rest * 100), payment_id: pay1.id } } } });
check((await order(o1.id)).refundStatus === 'Completed', 'refund.processed webhook marks the refund completed');
const calls = await sandbox('/calls');
check(calls.filter((c) => c.path.endsWith('/refund')).length >= 2, 'sandbox received the refund API calls', calls.filter((c) => c.path.endsWith('/refund')).length);
const cod = (await call(`admin/orders/${o4.id}/refund`, { method: 'POST', headers: A, body: { amount: 10, reason: 'unpaid' } }));
check(cod.status === 400, 'cannot refund an order that was never paid', cod.j?.message);
const mails = await sandbox('/mail', { to: `pay.a.${stamp}@buyer.test`.toLowerCase() });
check(mails.some((m) => m.subject.includes(o1.orderNumber) && /confirmed/i.test(m.subject)), 'customer receives the order confirmation email after paying online', mails.map((m) => m.subject).join(' | '));
done();
