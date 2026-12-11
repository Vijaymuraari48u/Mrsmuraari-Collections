import { Browser, expect, Page, test } from '@playwright/test';
import { adminPassword, adminToken, api, stamp, watchErrors } from './helpers';

// Private uploads in a real browser: seller KYC documents and affiliate payment screenshots.
// Checks the upload itself, the type/content/size checks, that nobody but an admin can open the file, and the admin review.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const FAKE_PDF = Buffer.from('<html><script>alert(1)</script></html>');

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/admin/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email').fill('admin@mrsmuraari.local');
  await page.getByLabel('Password').fill(adminPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
  return page;
}

/** A file must not be reachable at any public /media address, signed in or not. */
async function notPublic(page: Page, key: string) {
  const [dir, ...rest] = key.split('/');
  for (const p of [`/media/${key}`, `/media/${dir.replace('-', '%2D')}/${rest.join('/')}`, `/media/${dir}%2F${rest.join('%2F')}`]) {
    const r = await page.request.get(p, { maxRedirects: 0 });
    expect([p, r.status()]).toEqual([p, 404]);
  }
}

test('seller KYC: upload, refused files, private storage, admin view and approval', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const t = stamp(), email = `kyc.${t}@e2e.test`.toLowerCase();
  await page.goto('/vendor/register');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Store name *').fill(`E2E KYC Looms ${t}`);
  await page.getByLabel('Your name *').fill('KYC Tester');
  await page.getByLabel('Mobile *').fill('9123400002');
  await page.getByLabel('Email *').fill(email);
  await page.getByLabel('Password *', { exact: true }).fill('Seller12345');
  await page.getByLabel('Confirm password *').fill('Seller12345');
  await page.getByRole('button', { name: 'Create seller account' }).click();
  await expect(page).toHaveURL(/\/vendor\/dashboard/, { timeout: 30_000 });

  // KYC can be sent while the account is still awaiting approval.
  await page.goto('/vendor/profile');
  await expect(page.getByText('No documents uploaded yet.')).toBeVisible();
  await page.getByLabel('Document type').selectOption('pan_card');
  await page.getByLabel('Upload document').setInputFiles({ name: 'pan.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(page.locator('.alert.ok')).toHaveText('Document uploaded for review.');
  await expect(page.getByText(/PAN card · uploaded/)).toBeVisible();
  await expect(page.getByText(/KYC Submitted/i)).toBeVisible();

  // Refused: a web page renamed to .pdf, a type KYC does not take, and an oversized file. None of them is added to the list.
  await page.getByLabel('Upload document').setInputFiles({ name: 'cheque.pdf', mimeType: 'application/pdf', buffer: FAKE_PDF });
  await expect(page.locator('.alert.error')).toContainText('not a real PDF');
  await page.getByLabel('Upload document').setInputFiles({ name: 'cheque.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a....') });
  await expect(page.locator('.alert.error')).toContainText('Use PDF, JPG, PNG');
  await page.getByLabel('Upload document').setInputFiles({ name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024 + 10)]) });
  await expect(page.locator('.alert.error')).toContainText(/too large/i);
  await expect(page.getByText(/· uploaded/)).toHaveCount(1);

  // The stored file is not public, and a seller cannot use the admin download.
  const token = await adminToken();
  const v = (await api<{ items: Array<{ id: number; displayName: string }> }>(`admin/vendors?q=${encodeURIComponent(`E2E KYC Looms ${t}`)}`, { token })).items[0];
  const detail = await api<{ documents: Array<{ id: number; filePath: string }> }>(`admin/vendors/${v.id}`, { token });
  const doc = detail.documents[0];
  expect(doc.filePath).toMatch(/^vendor-kyc\/\d+\/.+\.pdf$/);
  await notPublic(page, doc.filePath);
  expect((await page.request.get(`/api/admin/vendors/documents/${doc.id}/file`)).status()).toBe(401);

  // Admin opens the document from the seller page and approves it.
  const admin = await adminPage(browser);
  await admin.goto(`/admin/vendors/${v.id}`);
  const view = admin.getByRole('link', { name: 'View', exact: true }).first();
  await expect(view).toHaveAttribute('href', `/api/admin/vendors/documents/${doc.id}/file`);
  const file = await admin.request.get(`/api/admin/vendors/documents/${doc.id}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toContain('application/pdf');
  expect(file.headers()['cache-control']).toContain('no-store');
  expect(Buffer.from(await file.body()).equals(PDF)).toBe(true);
  await admin.getByRole('button', { name: 'Approve' }).last().click();
  await expect(admin.locator('.alert.ok')).toContainText('Document approved');
  const audit = await api<{ items: Array<{ action: string; entityId: string | null }> }>('admin/audit?action=vendor.document.view', { token });
  expect(audit.items.some((a) => a.entityId === String(doc.id))).toBe(true);

  await page.reload();
  await expect(page.getByText('Approved').first()).toBeVisible();
  expect(errors.filter((e) => !/HTTP 4\d\d|status of 4\d\d/.test(e)), errors.join('\n')).toEqual([]);
});

test('affiliate payment proof: upload, refused files, private storage, admin view and approval', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const t = stamp(), email = `proof.${t}@e2e.test`.toLowerCase(), code = `PRF${t}`;
  await page.goto('/affiliate/apply');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Full name *').fill('Proof Tester');
  await page.getByLabel('Email *').fill(email);
  await page.getByLabel('Preferred coupon code').fill(code);
  await page.getByLabel('Password *', { exact: true }).fill('Affiliate12345');
  await page.getByLabel('Confirm password *').fill('Affiliate12345');
  await page.getByRole('button', { name: /apply|join|create|submit/i }).click();
  await expect(page).toHaveURL(/\/affiliate\/dashboard/, { timeout: 30_000 });

  const token = await adminToken();
  const list = await api<{ items: Array<{ id: number; email: string }> }>(`admin/affiliates?q=${encodeURIComponent(email)}`, { token });
  const aff = list.items.find((a) => a.email === email)!;
  await api(`admin/affiliates/${aff.id}`, { method: 'PUT', token, body: { status: 'approved' } });

  await page.goto('/affiliate/packages');
  await page.getByRole('button', { name: 'Paid by UPI / bank' }).first().click();
  const form = page.locator('form').filter({ hasText: 'Payment screenshot' });
  await form.getByLabel('UPI / bank transaction reference').fill(`UPI${t}`);
  await form.getByLabel('Payment screenshot').setInputFiles({ name: 'proof.pdf', mimeType: 'application/pdf', buffer: FAKE_PDF });
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.locator('.alert.error')).toContainText('not a real PDF');
  await form.getByLabel('Payment screenshot').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG });
  await form.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.locator('.alert.ok')).toContainText('Payment proof sent');
  await expect(page.getByText(/UPI\/bank/).first()).toBeVisible();

  const reqs = await api<Array<{ id: number; affiliateId: number; proofPath: string; paymentRef: string }>>('admin/affiliates/package-requests?status=awaiting_approval', { token });
  const req = reqs.find((r) => r.affiliateId === aff.id)!;
  expect(req.paymentRef).toBe(`UPI${t}`);
  expect(req.proofPath).toMatch(/^package-proofs\/.+\.png$/);
  await notPublic(page, req.proofPath);
  expect((await page.request.get(`/api/admin/affiliates/package-requests/${req.id}/proof`)).status()).toBe(401);

  const admin = await adminPage(browser);
  await admin.goto('/admin/affiliates');
  await admin.getByRole('button', { name: 'Package requests' }).click();
  const link = admin.locator(`a[href="/api/admin/affiliates/package-requests/${req.id}/proof"]`);
  await expect(link).toHaveText('View proof');
  const file = await admin.request.get(`/api/admin/affiliates/package-requests/${req.id}/proof`);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toContain('image/png');
  expect(Buffer.from(await file.body()).equals(PNG)).toBe(true);
  const audit = await api<{ items: Array<{ action: string; entityId: string | null }> }>('admin/audit?action=package.proof.view', { token });
  expect(audit.items.some((a) => a.entityId === String(req.id))).toBe(true);

  await api(`admin/affiliates/package-requests/${req.id}/decide`, { method: 'POST', token, body: { approve: true } });
  await page.reload();
  await expect(page.getByText(/Approved|Activated/i).first()).toBeVisible();
  expect(errors.filter((e) => !/HTTP 4\d\d|status of 4\d\d/.test(e)), errors.join('\n')).toEqual([]);
});
