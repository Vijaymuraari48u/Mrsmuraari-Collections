import { expect, test, type Page } from '@playwright/test';
import { API, adminToken, api, stamp, testProduct } from './helpers';
import { trackingConfig } from '../../apps/web/src/lib/tracking';

// Facebook Pixel and Google tag must stay separate per site: off on development and staging unless that site is
// given its own test IDs, and never loaded with a malformed ID. The browser part runs against a second web server
// started with fake test IDs (see tests/README.md); the real Facebook and Google scripts are replaced by stubs,
// so nothing ever reaches either company.
const TRACKING_WEB = process.env.MM_TRACKING_WEB; // e.g. http://localhost:3100
const PIXEL = '123456789012345';
const GTAG = 'G-TESTONLY01';
const TRACKERS = /connect\.facebook\.net|googletagmanager\.com|google-analytics\.com|facebook\.com\/tr/;

test.describe('tracking settings', () => {
  test('load only on the live site, or on purpose with separate IDs', () => {
    const ids = { NEXT_PUBLIC_FB_PIXEL_ID: PIXEL, NEXT_PUBLIC_GOOGLE_TAG_ID: GTAG };
    expect(trackingConfig({ ...ids, NEXT_PUBLIC_APP_ENV: 'production' })).toMatchObject({ pixelId: PIXEL, googleTagId: GTAG, debug: false });
    expect(trackingConfig({ ...ids, NEXT_PUBLIC_APP_ENV: 'staging' })).toMatchObject({ pixelId: null, googleTagId: null });
    expect(trackingConfig({ ...ids })).toMatchObject({ appEnv: 'development', pixelId: null, googleTagId: null });
    expect(trackingConfig({ ...ids, NEXT_PUBLIC_APP_ENV: 'staging', NEXT_PUBLIC_TRACKING_ENABLED: 'true' })).toMatchObject({ pixelId: PIXEL, googleTagId: GTAG, debug: true });
  });
  test('the live site\'s Pixel and Google tag never load anywhere but the live site', () => {
    const live = { NEXT_PUBLIC_FB_PIXEL_ID: '1280683672855995', NEXT_PUBLIC_GOOGLE_TAG_ID: 'GT-KFGVTXQB' };
    expect(trackingConfig({ ...live, NEXT_PUBLIC_APP_ENV: 'production' })).toMatchObject({ pixelId: live.NEXT_PUBLIC_FB_PIXEL_ID, googleTagId: live.NEXT_PUBLIC_GOOGLE_TAG_ID, debug: false });
    for (const appEnv of ['staging', 'development', undefined]) {
      expect(trackingConfig({ ...live, NEXT_PUBLIC_APP_ENV: appEnv, NEXT_PUBLIC_TRACKING_ENABLED: 'true' })).toMatchObject({ pixelId: null, googleTagId: null });
      expect(trackingConfig({ NEXT_PUBLIC_GOOGLE_TAG_ID: 'gt-kfgvtxqb', NEXT_PUBLIC_APP_ENV: appEnv, NEXT_PUBLIC_TRACKING_ENABLED: 'true' }).googleTagId).toBeNull();
    }
  });
  test('refuse IDs that are not real Pixel or Google tag IDs', () => {
    const bad = trackingConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_FB_PIXEL_ID: "1');alert(1);//", NEXT_PUBLIC_GOOGLE_TAG_ID: "G-X');alert(1)//" });
    expect(bad).toMatchObject({ pixelId: null, googleTagId: null });
  });
});

async function stubTrackers(page: Page) {
  const hits: string[] = [];
  await page.route(TRACKERS, (route) => { hits.push(route.request().url()); return route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* stub */' }); });
  return hits;
}

test('the normal development server loads no tracking at all', async ({ page }) => {
  const hits = await stubTrackers(page);
  await page.goto('/');
  await page.goto('/shop');
  await page.waitForLoadState('networkidle');
  expect(hits).toEqual([]);
  expect(await page.evaluate(() => typeof (window as any).fbq + typeof (window as any).gtag)).toBe('undefinedundefined');
});

test.describe('with separate test IDs switched on', () => {
  test.skip(!TRACKING_WEB, 'set MM_TRACKING_WEB to the tracking test server to run this part');

  test('page views and one purchase event reach the Pixel and the Google tag (stubbed)', async ({ page }) => {
    const token = await adminToken();
    const product = await testProduct(token, `TRK${stamp()}`);
    const detail = await api<{ variants: Array<{ offers: Array<{ id: number }> }> }>(`admin/catalog/products/${product.id}`, { token });
    const xff = { 'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 200) + 20}` };
    const cart = await fetch(`${API}cart`, { headers: xff });
    const cartToken = ((await cart.json()) as { token?: string }).token ?? cart.headers.get('x-cart-token')!;
    const C = { 'content-type': 'application/json', 'x-cart-token': cartToken, ...xff };
    await fetch(`${API}cart/items`, { method: 'POST', headers: C, body: JSON.stringify({ offerId: detail.variants[0].offers[0].id, quantity: 2 }) });
    const email = `track.${stamp()}@buyer.test`.toLowerCase();
    const placed = await fetch(`${API}checkout/place`, { method: 'POST', headers: C, body: JSON.stringify({ email, name: 'Tracking Test', phone: '9876500000', paymentMethod: 'cod',
      address: { firstName: 'Tracking', lastName: 'Test', addressLine: '1 Sandbox Road', city: 'Hyderabad', state: 'Telangana', pincode: '500001', country: 'India', phone: '9876500000' } }) });
    expect(placed.ok).toBeTruthy();
    const { orderNumber } = (await placed.json()) as { orderNumber: string };

    const hits = await stubTrackers(page);
    await page.goto(`${TRACKING_WEB}/`);
    await page.waitForFunction(() => Array.isArray((window as any).fbq?.queue) && Array.isArray((window as any).dataLayer));
    expect(hits.some((u) => u.includes('fbevents.js'))).toBeTruthy();
    expect(hits.some((u) => u.includes(`gtag/js?id=${GTAG}`))).toBeTruthy();

    // A client-side navigation sends another page view.
    await page.getByRole('link', { name: /shop/i }).first().click();
    await page.waitForURL(/\/shop/);

    const successUrl = `${TRACKING_WEB}/checkout/success/${orderNumber}?email=${encodeURIComponent(email)}`;
    await page.goto(successUrl);
    await expect(page.getByRole('heading', { name: 'Thank you for your order!' })).toBeVisible();
    await page.waitForFunction(() => (window as any).fbq.queue.some((c: unknown[]) => c[1] === 'Purchase'), undefined, { timeout: 10_000 });
    await page.reload(); // a reload must not count the sale twice
    await expect(page.getByRole('heading', { name: 'Thank you for your order!' })).toBeVisible();
    await page.waitForTimeout(2500);

    const fb = await page.evaluate(() => (window as any).fbq.queue.map((c: unknown[]) => Array.from(c)));
    const dl = await page.evaluate(() => (window as any).dataLayer.map((c: unknown[]) => Array.from(c)));
    expect(fb).toContainEqual(['init', PIXEL]);
    expect(fb).toContainEqual(['track', 'PageView']);
    expect(fb.filter((c: unknown[]) => c[1] === 'Purchase')).toHaveLength(0); // after the reload: not sent again
    expect(dl).toContainEqual(['config', GTAG, { debug_mode: true }]); // test site: Google debug mode only
    expect(dl.filter((c: unknown[]) => c[0] === 'event' && c[1] === 'purchase')).toHaveLength(0);
    expect(await page.evaluate((n) => sessionStorage.getItem(`mm_tracked_${n}`), orderNumber)).toBe('1');
  });

  test('purchase event carries the order total and items once', async ({ page }) => {
    // Same flow on a fresh browser session, checking the event contents before any reload.
    const token = await adminToken();
    const product = await testProduct(token, `TRP${stamp()}`);
    const detail = await api<{ variants: Array<{ offers: Array<{ id: number }> }> }>(`admin/catalog/products/${product.id}`, { token });
    const xff = { 'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 200) + 20}` };
    const cart = await fetch(`${API}cart`, { headers: xff });
    const cartToken = ((await cart.json()) as { token?: string }).token ?? cart.headers.get('x-cart-token')!;
    const C = { 'content-type': 'application/json', 'x-cart-token': cartToken, ...xff };
    await fetch(`${API}cart/items`, { method: 'POST', headers: C, body: JSON.stringify({ offerId: detail.variants[0].offers[0].id, quantity: 2 }) });
    const email = `track2.${stamp()}@buyer.test`.toLowerCase();
    const placed = await (await fetch(`${API}checkout/place`, { method: 'POST', headers: C, body: JSON.stringify({ email, name: 'Tracking Test', phone: '9876500000', paymentMethod: 'cod',
      address: { firstName: 'Tracking', lastName: 'Test', addressLine: '1 Sandbox Road', city: 'Hyderabad', state: 'Telangana', pincode: '500001', country: 'India', phone: '9876500000' } }) })).json() as { orderNumber: string };

    await stubTrackers(page);
    await page.goto(`${TRACKING_WEB}/checkout/success/${placed.orderNumber}?email=${encodeURIComponent(email)}`);
    await page.waitForFunction(() => (window as any).dataLayer?.some((c: unknown[]) => c[0] === 'event' && c[1] === 'purchase'), undefined, { timeout: 10_000 });
    const fb = await page.evaluate(() => (window as any).fbq.queue.map((c: unknown[]) => Array.from(c)));
    const dl = await page.evaluate(() => (window as any).dataLayer.map((c: unknown[]) => Array.from(c)));
    const fbBuy = fb.filter((c: unknown[]) => c[1] === 'Purchase');
    const gaBuy = dl.filter((c: unknown[]) => c[0] === 'event' && c[1] === 'purchase');
    expect(fbBuy).toHaveLength(1);
    expect(gaBuy).toHaveLength(1);
    expect(fbBuy[0][2]).toMatchObject({ currency: 'INR', num_items: 2 });
    expect(fbBuy[0][3]).toEqual({ eventID: placed.orderNumber });
    expect(fbBuy[0][2].value).toBeGreaterThan(0);
    expect(gaBuy[0][2]).toMatchObject({ transaction_id: placed.orderNumber, currency: 'INR', debug_mode: true, items: [expect.objectContaining({ item_name: product.name, quantity: 2 })] });
    expect(gaBuy[0][2].value).toBe(fbBuy[0][2].value);
  });
});
