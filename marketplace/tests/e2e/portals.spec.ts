import { expect, Page, test } from '@playwright/test';
import { adminToken, api, stamp, watchErrors } from './helpers';

// Seller and affiliate portals in a real browser: sign-up, approval, every menu page, a real action, sign-out.
async function clickThrough(page: Page, prefix: string, expected: number) {
  const side = page.locator('aside.side');
  await expect(side.locator(`a[href^="${prefix}"]`).first()).toBeVisible();
  const links = await side.locator(`a[href^="${prefix}"]`).evaluateAll((els) => els.map((e) => ({ label: (e.textContent ?? '').trim(), href: e.getAttribute('href')! })));
  expect(links.length).toBe(expected);
  for (const { label, href } of links) {
    await side.getByRole('link', { name: label, exact: true }).click();
    await page.waitForURL((u) => u.pathname === href, { timeout: 45_000 });
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main h1').first(), `heading on ${label}`).toBeVisible();
    await expect(page.locator('main .alert.error').filter({ hasText: /Something went wrong|Internal server error/ }), label).toHaveCount(0);
  }
}

test('seller: sign up → approval → menu → add a product → sign out', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const t = stamp(), email = `seller.${t}@e2e.test`.toLowerCase();
  await page.goto('/vendor/register');
  await page.getByLabel('Store name *').fill(`E2E Looms ${t}`);
  await page.getByLabel('Your name *').fill('Seller Tester');
  await page.getByLabel('Mobile *').fill('9123400000');
  await page.getByLabel('Email *').fill(email);
  await page.getByLabel('Password *', { exact: true }).fill('Seller12345');
  await page.getByLabel('Confirm password *').fill('Seller12345');
  await page.getByRole('button', { name: 'Create seller account' }).click();
  await expect(page).toHaveURL(/\/vendor\/dashboard/, { timeout: 30_000 });
  await expect(page.getByText(/pending|awaiting|review/i).first()).toBeVisible();

  const token = await adminToken();
  const vendors = await api<{ items: Array<{ id: number; email?: string; displayName: string }> }>(`admin/vendors?q=${encodeURIComponent(`E2E Looms ${t}`)}`, { token });
  const v = vendors.items.find((x) => x.displayName === `E2E Looms ${t}`)!;
  await api(`admin/vendors/${v.id}`, { method: 'PUT', token, body: { status: 'APPROVED', commissionPct: 12 } });
  await page.reload();
  await clickThrough(page, '/vendor/', 8);

  await page.goto('/vendor/products');
  await page.getByRole('link', { name: '+ Add product' }).click();
  await expect(page).toHaveURL(/\/vendor\/products\/new/);
  await page.getByLabel('Name *').fill(`E2E Seller Kurta ${t}`);
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Variants, price & stock' }).click();
  await page.getByLabel('SKU, variant 1').fill(`ESK-${t}`);
  await page.getByLabel('Size, variant 1').fill('L');
  await page.getByLabel('MRP, variant 1').fill('1500');
  await page.getByLabel('Price, variant 1').fill('1200');
  await page.getByLabel('Stock, variant 1').fill('7');
  await page.getByRole('button', { name: 'Save' }).click();
  // A new product opens in its own editor once saved (the short "saved" note may already be gone by then).
  await expect(page).toHaveURL(/\/vendor\/products\/\d+$/, { timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'View on site' })).toBeVisible();
  await page.goto('/vendor/products');
  await expect(page.getByText(`E2E Seller Kurta ${t}`)).toBeVisible();

  await page.locator('aside.side').getByText('Sign out').click();
  await expect(page).toHaveURL(/\/vendor\/login/);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('affiliate: apply → dashboard with code and link → menu → sign out', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const t = stamp(), email = `aff.${t}@e2e.test`.toLowerCase(), code = `E2E${t}`;
  await page.goto('/affiliate/apply');
  await page.getByLabel('Full name *').fill('Affiliate Tester');
  await page.getByLabel('Email *').fill(email);
  await page.getByLabel('Preferred coupon code').fill(code);
  await page.getByLabel('Password *', { exact: true }).fill('Affiliate12345');
  await page.getByLabel('Confirm password *').fill('Affiliate12345');
  await page.getByRole('button', { name: /apply|join|create|submit/i }).click();
  await expect(page).toHaveURL(/\/affiliate\/dashboard/, { timeout: 30_000 });
  await expect(page.getByText(code).first()).toBeVisible();
  await expect(page.getByText(/being reviewed/i).first()).toBeVisible();
  await expect(page.getByRole('textbox').filter({ hasText: '' }).first()).toHaveValue(new RegExp(`ref=${code}`));
  await clickThrough(page, '/affiliate/', 6);
  await page.locator('aside.side').getByText('Sign out').click();
  await expect(page).toHaveURL(/\/affiliate\/login/);
  await page.waitForLoadState('networkidle'); // let the sign-in form finish loading before typing
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Affiliate12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/affiliate\/dashboard/);
  expect(errors, errors.join('\n')).toEqual([]);
});
