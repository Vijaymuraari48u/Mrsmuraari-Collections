'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { call, inr } from '@/lib/client';
import { productHref } from '@/lib/types';

interface W { id: number; product: { id: number; name: string; slug: string; image: string | null; priceFrom: string | null; mrpFrom: string | null; inStock: boolean; category: { slug: string } | null } }

export default function Wishlist() {
  const [items, setItems] = useState<W[] | null>(null);
  const [auth, setAuth] = useState(true);
  const load = () => call<W[]>('wishlist').then(setItems).catch((e) => { if (e.status === 401) setAuth(false); setItems([]); });
  useEffect(() => { document.title = 'Wishlist | MrsMuraari'; load(); }, []);
  const remove = async (pid: number) => { await call(`wishlist/${pid}`, { method: 'DELETE' }).catch(() => {}); load(); };
  if (!auth) return <div className="section" style={{ textAlign: 'center' }}><h1>Your wishlist</h1><p>Please sign in to see your saved items.</p><Link className="btn" href="/login?next=/wishlist">Sign in</Link></div>;
  return (
    <div className="section">
      <h1>Your wishlist</h1>
      {items && !items.length && <p className="muted">No saved items yet. Tap ♡ on a product to save it.</p>}
      <div className="grid grid-products">
        {items?.map(({ product: p }) => (
          <div key={p.id} className="pcard">
            <Link href={productHref({ slug: p.slug, categorySlug: p.category?.slug })} className="img">{p.image && <img src={p.image} alt={p.name} loading="lazy" />}</Link>
            <div className="body">
              <Link href={productHref({ slug: p.slug, categorySlug: p.category?.slug })} className="name">{p.name}</Link>
              <div><span className="price">{inr(p.priceFrom)}</span></div>
              {!p.inStock && <span className="badge bad">Out of stock</span>}
              <button className="btn small ghost" onClick={() => remove(p.id)}>Remove</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
