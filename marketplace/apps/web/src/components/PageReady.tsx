'use client';
import { useEffect } from 'react';

const SKIP = new Set(['checkbox', 'radio', 'file', 'hidden', 'submit', 'button', 'reset', 'image', 'range', 'color']);

/**
 * Runs once when a page has finished loading in the browser (mounted in the root layout).
 *
 * 1. Keeps text typed before the page's scripts loaded. Form fields are visible and typeable a moment before React
 *    takes over; React keeps that text on screen but its own state stays empty, so the next re-render (for example
 *    when the page fetches something) would wipe it. Each field whose text differs from what the server sent is
 *    replayed as a normal input event, so the form's state picks it up.
 * 2. Hides images that fail to load, so the branded placeholder shows instead of the browser's broken-image icon.
 *
 * Sets <html data-hydrated="1"> when done (used by the browser tests).
 */
export function PageReady() {
  useEffect(() => {
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((el) => {
      if (el instanceof HTMLInputElement && SKIP.has(el.type)) return;
      const typed = el.value;
      if (typed === el.defaultValue) return;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setNative = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (!setNative) return;
      // React only reacts to an input event when the value differs from the one it last saw: reset what it saw,
      // put the typed text back without telling it, then fire the event.
      el.value = el.defaultValue;
      setNative.call(el, typed);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const broken = (img: HTMLImageElement) => img.classList.add('img-broken');
    document.querySelectorAll('img').forEach((img) => { if (img.complete && img.getAttribute('src') && img.naturalWidth === 0) broken(img); });
    const onError = (e: Event) => { if (e.target instanceof HTMLImageElement) broken(e.target); };
    const onLoad = (e: Event) => { if (e.target instanceof HTMLImageElement) e.target.classList.remove('img-broken'); };
    document.addEventListener('error', onError, true);
    document.addEventListener('load', onLoad, true);
    document.documentElement.dataset.hydrated = '1';
    return () => { document.removeEventListener('error', onError, true); document.removeEventListener('load', onLoad, true); };
  }, []);
  return null;
}
