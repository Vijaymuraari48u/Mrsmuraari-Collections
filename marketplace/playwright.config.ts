import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests. They drive the installed Google Chrome against the LOCAL dev servers
 * (web http://localhost:3000, API :4000, sandbox :4010, test MySQL :3307). Start those first; see tests/README.md.
 */
const WEB = process.env.MM_WEB ?? 'http://localhost:3000';
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(WEB)) throw new Error(`Refusing to run browser tests against ${WEB}`);

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'tests/e2e/.results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'tests/e2e/.report', open: 'never' }]],
  use: {
    baseURL: WEB,
    channel: process.env.PW_CHANNEL ?? 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 900 } } },
    { name: 'tablet', use: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false }, testMatch: /storefront|responsive|page-ready/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL ?? 'chrome' }, testMatch: /storefront|responsive|page-ready/ },
  ],
});
