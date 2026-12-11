import { expect, test, type Page } from '@playwright/test';

// Page-wide behaviour added by components/PageReady.tsx.
// Shoppers on slow phones can start typing before the page's scripts have loaded. Whatever they typed must still be
// there once the page becomes interactive, and the form must actually use it (not just display it).
async function typeBeforeScripts(page: Page, url: string, label: string, text: string) {
  const held: Array<() => void> = [];
  let holding = true;
  await page.route(/\/_next\/static\/chunks\//, async (route) => {
    if (!holding) return route.continue();
    await new Promise<void>((r) => held.push(r));
    return route.continue();
  });
  await page.goto(url, { waitUntil: 'commit' });
  const field = page.getByLabel(label, { exact: true }).first();
  await field.waitFor({ state: 'visible' });
  await field.pressSequentially(text);
  holding = false;
  held.splice(0).forEach((r) => r());
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1', undefined, { timeout: 60_000 });
  return field;
}

for (const [url, label] of [['/vendor/register', 'Email *'], ['/affiliate/apply', 'Email *'], ['/contact', 'Email']] as const) {
  test(`text typed before ${url} finishes loading is kept`, async ({ page }) => {
    const field = await typeBeforeScripts(page, url, label, 'early@typing.test');
    await expect(field).toHaveValue('early@typing.test');
    // One more key press: if the form had lost track of the early text, this would replace it with just "x".
    await field.press('End');
    await field.pressSequentially('x');
    await expect(field).toHaveValue('early@typing.testx');
  });
}

test('product images that fail to load are hidden so the placeholder shows (no broken-image icon)', async ({ page }) => {
  // Every product image fails: as if the image server were down.
  await page.route(/\.(jpe?g|png|webp|gif|avif)(\?|$)/i, (route) => route.abort());
  await page.goto('/shop');
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1');
  const imgs = page.locator('.pcard .img img');
  const n = await imgs.count();
  expect(n).toBeGreaterThan(0);
  // Load every card image now: with many products the mobile page is long and lazy images in the middle would never be requested.
  await page.evaluate(() => document.querySelectorAll<HTMLImageElement>('.pcard .img img').forEach((i) => { i.loading = 'eager'; }));
  // Scroll each time so lazy-loaded images further down are requested (and fail) too.
  const visibleImages = () => page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    return [...document.querySelectorAll<HTMLImageElement>('.pcard .img img')].filter((i) => getComputedStyle(i).visibility !== 'hidden').length;
  });
  await expect.poll(visibleImages, { timeout: 15_000 }).toBe(0);
});

test('working images stay visible', async ({ page }) => {
  // Serve a valid picture for every product image, so the result does not depend on the test data's images.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route(/\.(jpe?g|png|webp|gif|avif)(\?|$)/i, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
  await page.goto('/shop');
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1');
  // Load every card image now: with many products the mobile page is long and lazy images in the middle would never be requested.
  await page.evaluate(() => document.querySelectorAll<HTMLImageElement>('.pcard .img img').forEach((i) => { i.loading = 'eager'; }));
  const state = () => page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    return [...document.querySelectorAll<HTMLImageElement>('.pcard .img img')]
      .map((i) => ({ loaded: i.complete && i.naturalWidth > 0, visible: getComputedStyle(i).visibility === 'visible', broken: i.classList.contains('img-broken') }));
  });
  await expect.poll(async () => (await state()).every((i) => i.loaded), { timeout: 15_000 }).toBe(true);
  const imgs = await state();
  expect(imgs.length).toBeGreaterThan(0);
  expect(imgs.every((i) => i.visible && !i.broken), 'every image that loaded is shown').toBeTruthy();
});
