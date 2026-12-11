import { BrowserContext, expect, Page, test } from '@playwright/test';
import { adminPassword, adminToken, api } from './helpers';

// Admin voice announcements in a real browser. Speech is replaced by a recorder (no sound), so the test sees exactly what would be spoken.
const RECORDER = () => {
  const spoken: string[] = [];
  (window as unknown as { __spoken: string[] }).__spoken = spoken;
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    speak(u: { text: string; onend?: () => void }) { spoken.push(u.text); setTimeout(() => u.onend?.(), 20); },
    cancel() {}, getVoices: () => [],
  } });
  (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { text: string; lang = ''; volume = 1; rate = 1; onend?: () => void; onerror?: () => void; constructor(t: string) { this.text = t; } };
};
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.slice());

async function signIn(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto('/admin/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email').fill('admin@mrsmuraari.local');
  await page.getByLabel('Password').fill(adminPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
  return page;
}

test('voice alerts: turn on, expire stale ones, speak a new announcement once across two tabs', async ({ browser }) => {
  test.setTimeout(180_000);
  const token = await adminToken();
  const { settings } = await api<{ settings: { enabled: boolean; engine: string; quietStart: string; quietEnd: string } }>('admin/voice-announcements', { token });
  test.skip(!settings.enabled || settings.engine !== 'browser' || !!(settings.quietStart && settings.quietEnd), 'voice centre must be on, browser speech, no quiet hours');
  // An earlier interrupted run can leave its test announcement queued (same fixed text). Claim those first, so
  // this run counts only its own announcement.
  const leftovers = (await api<{ items: Array<{ id: number; status: string; messageText: string }> }>('admin/voice-announcements', { token })).items
    .filter((a) => a.status === 'queued' && a.messageText === 'This is a test announcement from MrsMuraari voice centre.');
  for (const a of leftovers) await api(`admin/voice-announcements/mark-played/${a.id}`, { method: 'POST', token });

  const ctx = await browser.newContext();
  await ctx.addInitScript(RECORDER);
  const tab1 = await signIn(ctx);
  await tab1.waitForLoadState('networkidle'); // the toggle reads its saved state on load; clicking before that can be undone
  await tab1.getByRole('button', { name: /Enable voice alerts/ }).click();
  await expect(tab1.getByRole('button', { name: /Voice on/ })).toBeVisible();
  const tab2 = await ctx.newPage(); // same admin, second tab: voice is already on there (remembered in this browser)
  await tab2.goto('/admin/dashboard');
  await expect(tab2.getByRole('button', { name: /Voice on/ })).toBeVisible();

  // The first poll expires anything older than 30 minutes instead of reading it out.
  await expect.poll(async () => (await api<{ items: Array<{ status: string; createdAt: string }> }>('admin/voice-announcements', { token })).items
    .filter((a) => a.status === 'queued' && Date.now() - new Date(a.createdAt).getTime() > 30 * 60_000).length, { timeout: 30_000 }).toBe(0);

  await api('admin/voice-announcements/test', { method: 'POST', token });
  const TEXT = 'This is a test announcement from MrsMuraari voice centre.';
  const both = async () => [...(await spoken(tab1)), ...(await spoken(tab2))];
  await expect.poll(async () => (await both()).filter((t) => t === TEXT).length, { timeout: 60_000, intervals: [1000] }).toBe(1);
  // Give both tabs another polling round: it must still have been spoken exactly once.
  await tab1.waitForTimeout(21_000);
  const all = await both();
  expect(all.filter((t) => t === TEXT)).toHaveLength(1);

  // Turning it off stops announcements in this tab.
  await tab1.getByRole('button', { name: /Voice on/ }).click();
  await expect(tab1.getByRole('button', { name: /Enable voice alerts/ })).toBeVisible();
  await ctx.close();
});
