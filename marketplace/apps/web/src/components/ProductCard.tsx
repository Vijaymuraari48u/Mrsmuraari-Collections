import Link from 'next/link';
import { inr, pct } from '@/lib/format';

export interface CardProduct { id: number; name: string; slug: string; url?: string; image?: string | null; priceFrom?: number; mrpFrom?: number; inStock?: boolean; ratingAvg?: number; ratingCount?: number }

export function ProductCard({ p }: { p: CardProduct }) {
  const href = p.url ?? `/product/${p.slug}`;
  const off = pct(Number(p.mrpFrom ?? 0), Number(p.priceFrom ?? 0));
  return (
    <Link href={href} className="pcard">
      <div className="img">{p.image ? <img src={p.image} alt={p.name} loading="lazy" /> : null}</div>
      <div className="body">
        <div className="name">{p.name}</div>
        <div>
          <span className="price">{inr(p.priceFrom)}</span>
          {off > 0 && <><span className="mrp">{inr(p.mrpFrom)}</span><span className="off">{off}% off</span></>}
        </div>
        {!!p.ratingCount && <div className="stars">{'★'.repeat(Math.round(p.ratingAvg ?? 0))}<span className="muted small"> ({p.ratingCount})</span></div>}
        {p.inStock === false && <span className="badge bad">Out of stock</span>}
      </div>
    </Link>
  );
}

export function ProductGrid({ items }: { items: CardProduct[] }) {
  if (!items?.length) return <p className="muted">No products found.</p>;
  return <div className="grid grid-products">{items.map((p) => <ProductCard key={p.id} p={p} />)}</div>;
}
