import { expect, test } from '@playwright/test';
import { adminToken, api, devEnv, hmac, SANDBOX, stamp, testProduct, watchErrors } from './helpers';

// Browser-side wiring of Razorpay Checkout and the Google button. The real third-party scripts are replaced
// by small stand-ins that talk to the LOCAL sandbox, so no real payment or Google account is involved.
const RZP_STUB = `window.Razorpay = function (o) {
  this.on = function () {};
  this.open = async function () { const r = await window.mmSandboxPay(o.order_id, o.amount, o.key); o.handler(r); };
};`;
const GSI_STUB = `window.google = { accounts: { id: {
  initialize: function (o) { window.__gsi = o; },
  renderButton: function (el) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Continue with Google (sandbox)';
    b.onclick = async function () { const t = await window.mmGoogleToken(); window.__gsi.callback({ credential: t }); }; el.appendChild(b); },
} } };`;

test('online payment: checkout opens Razorpay, payment is verified, order is paid', async ({ page }) => {
  const errors = watchErrors(page);
  const secret = devEnv('RAZORPAY_KEY_SECRET');
  expect(devEnv('RAZORPAY_KEY_ID')).toMatch(/^rzp_test_/);
  let keySeen = '';
  await page.exposeFunction('mmSandboxPay', async (orderId: string, amount: number, key: string) => {
    keySeen = key;
    const p = await (await fetch(`${SANDBOX}/_control/razorpay/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order_id: orderId, amount }) })).json();
    return { razorpay_order_id: orderId, razorpay_payment_id: p.id, razorpay_signature: hmac(secret, `${orderId}|${p.id}`) };
  });
  await page.route('https://checkout.razorpay.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: RZP_STUB }));

  const token = await adminToken();
  const product = await testProduct(token);
  await page.goto(`/product/${product.slug}`);
  await page.getByRole('button', { name: 'S', exact: true }).click();
  await page.getByRole('button', { name: 'Buy now' }).click();
  await expect(page).toHaveURL(/\/checkout/);
  const email = `online.${stamp()}@buyer.test`.toLowerCase();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mobile').first().fill('9876509999');
  await page.getByLabel('First name').fill('Online');
  await page.getByLabel('Mobile').nth(1).fill('9876509999');
  await page.getByLabel('PIN code').fill('500001');
  await page.getByLabel('Address (house no, street, area)').fill('9 Sandbox Street');
  await page.getByLabel('City').fill('Hyderabad');
  await page.getByLabel('State').selectOption('Telangana');
  await page.getByLabel('Pay online (UPI, cards, net banking, wallets)').check();
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/checkout\/success\//, { timeout: 30_000 });
  expect(keySeen).toBe('rzp_test_localsandbox');
  const orderNumber = decodeURIComponent(page.url().split('/checkout/success/')[1].split('?')[0]);
  const o = (await api<{ items: Array<{ orderNumber: string; paymentStatus: string; status: string }> }>(`admin/orders?q=${orderNumber}`, { token })).items.find((x) => x.orderNumber === orderNumber);
  expect(o?.paymentStatus).toBe('PAID');
  expect(o?.status).toBe('CONFIRMED');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Google button signs the customer in', async ({ page }) => {
  const errors = watchErrors(page);
  const email = `gbtn.${stamp()}@gmail.test`.toLowerCase();
  await page.exposeFunction('mmGoogleToken', async () => (await (await fetch(`${SANDBOX}/_control/google/token`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ iss: 'https://accounts.google.com', aud: devEnv('GOOGLE_CLIENT_ID'), email_verified: 'true', email, sub: `btn-${email}`, name: 'Button Tester' }) })).json()).id_token);
  await page.route('https://accounts.google.com/gsi/client**', (r) => r.fulfill({ contentType: 'application/javascript', body: GSI_STUB }));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with Google (sandbox)' }).click();
  await expect(page).toHaveURL(/\/account/, { timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'My account' })).toBeVisible();
  await page.goto('/account/profile');
  await expect(page.getByRole('textbox', { name: /^Email/ })).toHaveValue(email);
  expect(errors, errors.join('\n')).toEqual([]);
});
