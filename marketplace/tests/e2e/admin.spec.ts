import { expect, test } from '@playwright/test';
import { adminPassword, watchErrors } from './helpers';

// Full admin-panel click-through in a real browser: sign in, open every menu item, check each page renders
// (heading, no error banner, no script errors, no server errors), open detail screens, then sign out.

test('admin signs in and every menu page works', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel('Email').fill('admin@mrsmuraari.local');
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.alert.error')).toBeVisible();
  await page.getByLabel('Password').fill(adminPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);

  const side = page.locator('aside.side');
  await expect(side.getByRole('link', { name: 'My profile' })).toBeVisible();
  const links = await side.locator('a[href^="/admin/"]').evaluateAll((els) => els.map((e) => ({ label: (e.textContent ?? '').trim(), href: e.getAttribute('href')! })));
  const labels = links.map((l) => l.label);
  expect(labels.length).toBe(24); // every item in the admin menu (apps/web/src/app/admin/(panel)/layout.tsx)
  const visited: string[] = [];
  for (const { label, href } of links) {
    await side.getByRole('link', { name: label, exact: true }).click();
    await page.waitForURL((u) => u.pathname === href, { timeout: 45_000 });
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main h1').first(), `heading on ${label}`).toBeVisible();
    await expect(page.locator('main .alert.error').filter({ hasText: /Something went wrong|Internal server error|Invalid URL|Missing permission/ }), `error banner on ${label}`).toHaveCount(0);
    await expect(page.getByText(/Application error|Unhandled Runtime Error|This page could not be found/)).toHaveCount(0);
    visited.push(`${label} → ${new URL(page.url()).pathname}`);
  }
  console.log(`Visited ${visited.length} admin pages:\n  ${visited.join('\n  ')}`);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('admin opens detail screens and tabs', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.goto('/admin/login');
  await page.getByLabel('Email').fill('admin@mrsmuraari.local');
  await page.getByLabel('Password').fill(adminPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);

  // Order detail
  await page.goto('/admin/orders');
  await page.locator('main table a[href^="/admin/orders/"]').first().click();
  await expect(page).toHaveURL(/\/admin\/orders\/\d+/);
  await expect(page.locator('main h1')).toContainText(/MM|Order|#/);
  // Product editor
  await page.goto('/admin/products');
  await page.locator('main table a[href^="/admin/products/"]').first().click();
  await expect(page).toHaveURL(/\/admin\/products\/\d+/);
  await expect(page.getByLabel('Product name').or(page.getByLabel('Name')).first()).not.toHaveValue('');
  // Customer, vendor and affiliate details
  for (const [list, prefix] of [['/admin/customers', '/admin/customers/'], ['/admin/vendors', '/admin/vendors/'], ['/admin/affiliates', '/admin/affiliates/']] as const) {
    await page.goto(list);
    const link = page.locator(`main a[href^="${prefix}"]`).first();
    if (await link.count()) { await link.click(); await expect(page).toHaveURL(new RegExp(`${prefix}\\d+`)); await expect(page.locator('main h1').first()).toBeVisible(); }
  }
  // Tabs on multi-section pages
  for (const url of ['/admin/import', '/admin/shipping', '/admin/affiliates', '/admin/content', '/admin/seo', '/admin/marketing', '/admin/suppliers', '/admin/reports']) {
    await page.goto(url);
    const tabs = page.locator('main .tabs button, main .tabs a');
    const n = await tabs.count();
    for (let i = 0; i < n; i++) {
      await tabs.nth(i).click();
      await page.waitForLoadState('networkidle');
      // A clear explanation (e.g. "SheScale is not connected yet") is fine; a generic failure is not.
      await expect(page.locator('main .alert.error').filter({ hasText: /Something went wrong|Internal server error|Invalid URL/ }), `${url} tab ${i + 1}`).toHaveCount(0);
    }
  }
  // Sign out
  await page.locator('aside.side').getByText('Sign out').click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.goto('/admin/orders');
  await expect(page).toHaveURL(/\/admin\/login/);
  expect(errors, errors.join('\n')).toEqual([]);
});
