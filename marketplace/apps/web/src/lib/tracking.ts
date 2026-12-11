/**
 * Facebook Pixel and Google tag settings for the shop.
 *
 * Kept apart per site so test traffic never reaches the live site's reports:
 *   NEXT_PUBLIC_APP_ENV          production | staging | development (default development)
 *   NEXT_PUBLIC_FB_PIXEL_ID      Pixel ID (digits only)
 *   NEXT_PUBLIC_GOOGLE_TAG_ID    Google tag ID (G-…, AW-… or GT-…)
 *   NEXT_PUBLIC_TRACKING_ENABLED set to true on staging/development only when it uses its OWN test IDs
 * Tracking loads only when an ID is set AND (APP_ENV is production OR TRACKING_ENABLED=true).
 * The IDs are checked against their formats before they are written into the page.
 */
/**
 * The live mrsmuraari.com Pixel and Google tag (public IDs, visible in the live site's page source). They are refused on every
 * site except production, even with NEXT_PUBLIC_TRACKING_ENABLED=true, so staging test orders can never reach live reports.
 */
export const LIVE_TRACKING_IDS = { pixel: '1280683672855995', googleTag: 'GT-KFGVTXQB' };

export interface TrackingConfig { appEnv: string; pixelId: string | null; googleTagId: string | null; debug: boolean }

export function trackingConfig(e: Record<string, string | undefined>): TrackingConfig {
  const appEnv = e.NEXT_PUBLIC_APP_ENV === 'production' || e.NEXT_PUBLIC_APP_ENV === 'staging' ? e.NEXT_PUBLIC_APP_ENV : 'development';
  const on = appEnv === 'production' || e.NEXT_PUBLIC_TRACKING_ENABLED === 'true';
  const pixel = (e.NEXT_PUBLIC_FB_PIXEL_ID ?? '').trim();
  const tag = (e.NEXT_PUBLIC_GOOGLE_TAG_ID ?? '').trim();
  const live = appEnv === 'production';
  return {
    appEnv,
    pixelId: on && /^\d{6,20}$/.test(pixel) && (live || pixel !== LIVE_TRACKING_IDS.pixel) ? pixel : null,
    googleTagId: on && /^(G|AW|GT|DC)-[A-Z0-9]{4,20}$/i.test(tag) && (live || tag.toUpperCase() !== LIVE_TRACKING_IDS.googleTag) ? tag : null,
    // Outside production, Google tag events are sent in debug mode so they show in DebugView, not in normal reports.
    debug: appEnv !== 'production',
  };
}

// NEXT_PUBLIC_ values are fixed at build time, so they must be referenced by their full names here.
export const TRACKING = trackingConfig({
  NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  NEXT_PUBLIC_FB_PIXEL_ID: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
  NEXT_PUBLIC_GOOGLE_TAG_ID: process.env.NEXT_PUBLIC_GOOGLE_TAG_ID,
  NEXT_PUBLIC_TRACKING_ENABLED: process.env.NEXT_PUBLIC_TRACKING_ENABLED,
});

type Fbq = (...a: unknown[]) => void;
type Gtag = (...a: unknown[]) => void;
const w = () => (typeof window === 'undefined' ? null : (window as unknown as { fbq?: Fbq; gtag?: Gtag }));

export function trackPageView(path: string) {
  const g = w(); if (!g) return;
  if (TRACKING.pixelId) g.fbq?.('track', 'PageView');
  if (TRACKING.googleTagId) g.gtag?.('event', 'page_view', { page_path: path, ...(TRACKING.debug ? { debug_mode: true } : {}) });
}

export function trackPurchase(p: { orderNumber: string; value: number; items: Array<{ name: string; quantity: number; price: number }> }) {
  const g = w(); if (!g) return;
  if (TRACKING.pixelId) g.fbq?.('track', 'Purchase', { value: p.value, currency: 'INR', content_type: 'product', num_items: p.items.reduce((n, i) => n + i.quantity, 0) }, { eventID: p.orderNumber });
  if (TRACKING.googleTagId) g.gtag?.('event', 'purchase', { transaction_id: p.orderNumber, value: p.value, currency: 'INR',
    items: p.items.map((i) => ({ item_name: i.name, quantity: i.quantity, price: i.price })), ...(TRACKING.debug ? { debug_mode: true } : {}) });
}
