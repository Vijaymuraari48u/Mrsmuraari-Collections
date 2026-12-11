import { test } from '@playwright/test';
import { adminToken, noHorizontalScroll, testProduct, watchErrors } from './helpers';

// Layout check on desktop, tablet and phone: no sideways scrolling and no script errors on the main shop pages.
// Screenshots are saved to tests/e2e/.screens for visual review.
let product: { slug: string; name: string };
test.beforeAll(async () => { product = await testProduct(await adminToken()); });

const pages = () => [
  ['home', '/'], ['shop', '/shop'], ['category', '/categories'], ['product', `/product/${product.slug}`], ['search', '/shop?q=saree'],
  ['cart', '/cart'], ['login', '/login'], ['register', '/register'], ['track', '/track'], ['contact', '/contact'], ['faq', '/faq'], ['blog', '/blog'],
  ['seller-join', '/vendor/register'], ['affiliate-join', '/affiliate/apply'],
];

test('main pages fit the screen without errors', async ({ page }, info) => {
  const errors = watchErrors(page);
  for (const [name, url] of pages()) {
    await page.goto(url, { waitUntil: 'networkidle' });
    await noHorizontalScroll(page, `${info.project.name} ${url}`);
    await page.screenshot({ path: `tests/e2e/.screens/${info.project.name}-${name}.png`, fullPage: false });
  }
  test.expect(errors, errors.join('\n')).toEqual([]);
});
