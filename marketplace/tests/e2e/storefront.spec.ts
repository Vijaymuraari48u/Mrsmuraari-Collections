import { expect, test } from '@playwright/test';
import { adminToken, api, stamp, testProduct, watchErrors } from './helpers';

// Shopper journeys on desktop, tablet and phone: search, product page, size choice, bag, checkout (cash on delivery),
// account sign-up and filters. Runs against the local dev servers and test database only.
let product: { id: number; name: string; slug: string };
let token: string;
test.beforeAll(async () => { token = await adminToken(); product = await testProduct(token); });

test('search → product → bag → checkout (COD) → order confirmation', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const search = page.getByLabel('Search products');
  await search.fill(product.name);
  await search.press('Enter');
  await expect(page).toHaveURL(/\/shop\?q=/);
  await page.getByRole('link', { name: new RegExp(product.name) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: product.name })).toBeVisible();

  await page.getByRole('button', { name: 'M', exact: true }).click();
  await expect(page.getByText('Size: M')).toBeVisible();
  await page.getByRole('button', { name: 'Add to bag' }).click();
  await expect(page.getByText('Added to your bag.')).toBeVisible();
  await expect(page.locator('.cart-count')).toHaveText('1');

  await page.goto('/cart');
  await expect(page.getByText(product.name).first()).toBeVisible();
  await page.getByRole('link', { name: /checkout/i }).first().click();
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();

  const email = `e2e.${info.project.name}.${stamp()}@buyer.test`;
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mobile').first().fill('9876501234');
  await page.getByLabel('First name').fill('Browser');
  await page.getByLabel('Last name').fill('Tester');
  await page.getByLabel('Mobile').nth(1).fill('9876501234');
  await page.getByLabel('PIN code').fill('500001');
  await page.getByLabel('Address (house no, street, area)').fill('7 Playwright Lane');
  await page.getByLabel('City').fill('Hyderabad');
  await page.getByLabel('State').selectOption('Telangana');
  await page.getByLabel('Cash on delivery').check();
  await page.getByRole('button', { name: /Place order/ }).click();
  await expect(page).toHaveURL(/\/checkout\/success\//, { timeout: 30_000 });
  const orderNumber = decodeURIComponent(page.url().split('/checkout/success/')[1].split('?')[0]);
  await expect(page.getByText(orderNumber).first()).toBeVisible();

  const list = await api<{ items: Array<{ orderNumber: string; status: string; paymentMethod: string }> }>(`admin/orders?q=${orderNumber}`, { token });
  const o = list.items.find((x) => x.orderNumber === orderNumber);
  expect(o?.status).toBe('CONFIRMED');
  expect(o?.paymentMethod).toBe('cod');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('filters work on every screen size', async ({ page }, info) => {
  await page.goto('/shop?q=E2E+Banarasi');
  if (info.project.name !== 'desktop') {
    await expect(page.getByRole('complementary', { name: 'Filters' })).toBeHidden();
    await page.locator('label.filters-button').click();
  }
  const filters = page.getByRole('complementary', { name: 'Filters' });
  await expect(filters).toBeVisible();
  await filters.getByRole('link', { name: 'M', exact: true }).click();
  await expect(page).toHaveURL(/sizes=M/);
  await expect(page.locator('.pcard').first()).toBeVisible();
  if (info.project.name !== 'desktop') await expect(page.locator('label.filters-button')).toContainText('(1)');
});

test('customer can create an account, see it and sign out', async ({ page }, info) => {
  const email = `cust.${info.project.name}.${stamp()}@shopper.test`.toLowerCase();
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Account Tester');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Shopper12345');
  await page.getByLabel('Confirm password').fill('Shopper12345');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/account/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My account' })).toBeVisible();
  await page.getByRole('link', { name: 'Profile' }).click();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Account Tester');
  await expect(page.getByRole('textbox', { name: /^Email/ })).toHaveValue(email);
  await page.goto('/account/logout');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible({ timeout: 20_000 });
});
