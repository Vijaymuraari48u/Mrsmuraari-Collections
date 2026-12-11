'use client';
import { useEffect } from 'react';
import { trackPurchase } from '@/lib/tracking';

/** Sends the purchase event once per order, even if the confirmation page is reloaded. */
export function TrackPurchase(p: { orderNumber: string; value: number; items: Array<{ name: string; quantity: number; price: number }> }) {
  useEffect(() => {
    const key = `mm_tracked_${p.orderNumber}`;
    try { if (sessionStorage.getItem(key)) return; } catch { /* private mode: send anyway */ }
    // Give the tracking scripts a moment to load on a direct visit. Marked as sent only once it really fires,
    // so a re-run of this effect (React development mode, fast navigation) cannot swallow the event.
    const t = setTimeout(() => {
      try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* ignore */ }
      trackPurchase(p);
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.orderNumber]);
  return null;
}
