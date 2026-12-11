'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { call } from '@/lib/client';

/** Search with suggestions + live cart count. Cart count refreshes on the "cart:changed" event. */
export function HeaderClient({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [suggest, setSuggest] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const load = () => call<{ items: Array<{ quantity: number }> }>('cart').then((c) => setCount(c.items.reduce((s, i) => s + i.quantity, 0))).catch(() => undefined);
    load();
    window.addEventListener('cart:changed', load);
    // Referral links: /?ref=CODE attaches the affiliate to the cart (legacy AffiliateRef).
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref && /^[A-Za-z0-9_-]{2,40}$/.test(ref)) {
      document.cookie = `mm_ref=${encodeURIComponent(ref)}; path=/; max-age=${30 * 86400}; samesite=lax`;
      call('cart/referral', { body: { code: ref } }).then(load).catch(() => undefined);
    }
    return () => window.removeEventListener('cart:changed', load);
  }, []);

  const onChange = (v: string) => {
    setQ(v);
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setSuggest([]); return; }
    timer.current = setTimeout(() => call<string[]>('catalog/suggest', { query: { q: v } }).then(setSuggest).catch(() => setSuggest([])), 200);
  };
  const go = (term: string) => { setSuggest([]); router.push(`/shop?q=${encodeURIComponent(term)}`); };

  return (
    <>
      <form className="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(q.trim()); }} style={{ position: 'relative' }}>
        <input value={q} onChange={(e) => onChange(e.target.value)} placeholder="Search sarees, kurtis, lehengas…" aria-label="Search products" />
        <button className="btn" type="submit">Search</button>
        {suggest.length > 0 && (
          <div className="card" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 60, padding: 6 }}>
            {suggest.map((s) => <div key={s} style={{ padding: '6px 10px', cursor: 'pointer' }} onMouseDown={() => go(s)}>{s}</div>)}
          </div>
        )}
      </form>
      <div className="icons">
        <Link href="/wishlist">♡ Wishlist</Link>
        <Link href={signedIn ? '/account' : '/login'}>{signedIn ? 'My account' : 'Sign in'}</Link>
        <Link href="/cart">Cart<span className="cart-count">{count}</span></Link>
      </div>
    </>
  );
}
