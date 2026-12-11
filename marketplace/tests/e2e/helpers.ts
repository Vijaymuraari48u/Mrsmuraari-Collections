import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { expect, Page } from '@playwright/test';

export const ROOT = path.resolve(__dirname, '../..');
export const API = process.env.MM_API ?? 'http://localhost:4000/api/';
export const SANDBOX = process.env.MM_SANDBOX ?? 'http://127.0.0.1:4010';
export const stamp = () => Date.now().toString(36).slice(-6).toUpperCase();

export function adminPassword(): string {
  if (process.env.TEST_ADMIN_PASSWORD) return process.env.TEST_ADMIN_PASSWORD;
  return fs.readFileSync(path.join(ROOT, '.devdb/README.txt'), 'utf8').match(/admin@mrsmuraari\.local \/ (\S+)/)![1];
}
export function devEnv(name: string): string {
  const m = fs.readFileSync(path.join(ROOT, 'apps/api/.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}
export async function api<T = any>(p: string, opts: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const r = await fetch(API + p, { method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.99.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${p} → ${r.status} ${t.slice(0, 300)}`);
  return (t ? JSON.parse(t) : null) as T;
}
export const adminToken = async () => (await api<{ token: string }>('admin/auth/login', { body: { email: 'admin@mrsmuraari.local', password: adminPassword() } })).token;

/** Creates a live first-party product with two sizes for browser tests. */
export async function testProduct(token: string, tag = stamp()) {
  const name = `E2E Banarasi Saree ${tag}`;
  const { id } = await api<{ id: number }>('admin/catalog/products', { token, body: { name, categoryId: 1, status: 'ACTIVE', description: '<p>Browser test product</p>',
    variants: [{ sku: `E2E-S-${tag}`, size: 'S', color: 'Gold' }, { sku: `E2E-M-${tag}`, size: 'M', color: 'Gold' }],
    offers: [{ variantSku: `E2E-S-${tag}`, mrp: 3200, price: 2750, stock: 20 }, { variantSku: `E2E-M-${tag}`, mrp: 3200, price: 2750, stock: 20 }] } });
  const p = await api<{ slug: string }>(`admin/catalog/products/${id}`, { token });
  return { id, name, slug: p.slug };
}

/** Collects browser console errors and failed same-origin requests during a test. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|google|GSI_LOGGER|razorpay|Download the React DevTools/i.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
  // Broken images from deliberately bad import-test data (127.0.0.1:4599) are not app errors.
  page.on('requestfailed', (r) => { if (!r.url().includes('127.0.0.1:4599') && !/google|razorpay/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`request failed: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  return errors;
}

export async function noHorizontalScroll(page: Page, label: string) {
  const { sw, iw, culprit } = await page.evaluate(() => {
    const iw = window.innerWidth; let culprit = '';
    for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      if (r.right > iw + 1 && getComputedStyle(el).position !== 'fixed' && el.offsetParent !== null) {
        let p: HTMLElement | null = el.parentElement; let clipped = false;
        while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'hidden' || o === 'scroll') { clipped = true; break; } p = p.parentElement; }
        if (!clipped) { culprit = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)}`; break; }
      }
    }
    return { sw: document.documentElement.scrollWidth, iw, culprit };
  });
  expect(sw, `${label}: page wider than screen (${sw} > ${iw}) ${culprit}`).toBeLessThanOrEqual(iw + 1);
}

export const hmac = (key: string, s: string) => crypto.createHmac('sha256', key).update(s).digest('hex');
