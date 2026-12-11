import Link from 'next/link';
import { api } from '@/lib/server-api';
import { ProductGrid, CardProduct } from '@/components/ProductCard';
import { RecentlyViewed } from '@/components/RecentlyViewed';

export const revalidate = 300;

interface Cat { id: number; name: string; slug: string; image: string | null; children: Cat[] }
type Search = { items: CardProduct[] };

export default async function Home() {
  const [cats, featured, latest, settings] = await Promise.all([
    api<Cat[]>('catalog/categories', { query: { nav: 1 }, revalidate: 300 }).catch(() => [] as Cat[]),
    api<Search>('catalog/products', { query: { sort: 'featured', pageSize: 12, inStock: 1 }, revalidate: 300 }).catch(() => ({ items: [] })),
    api<Search>('catalog/products', { query: { sort: 'newest', pageSize: 12 }, revalidate: 300 }).catch(() => ({ items: [] })),
    api<Record<string, string | null>>('content/settings', { revalidate: 300 }).catch(() => ({} as Record<string, string | null>)),
  ]);
  return (
    <>
      <section className="section">
        <div className="card" style={{ background: 'linear-gradient(120deg,#240E4E,#33186A)', color: '#fff', padding: '42px 28px', border: 0, borderBottom: '4px solid #FFE956' }}>
          <h1 style={{ fontSize: '2rem', color: '#fff' }}>{settings.home_hero_title || 'Timeless ethnic wear, delivered across India'}</h1>
          <p style={{ maxWidth: 560, opacity: .92 }}>{settings.home_hero_subtitle || 'Sarees, kurtis, lehengas and more — handpicked by MrsMuraari and trusted sellers.'}</p>
          <Link href="/shop" className="btn" style={{ marginTop: 10 }}>Shop the collection</Link>
        </div>
      </section>
      {cats.length > 0 && (
        <section className="section">
          <h2>Shop by category</h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>
            {cats.map((c) => (
              <Link key={c.id} href={`/shop/category/${c.slug}`} className="card center" style={{ padding: 10 }}>
                {c.image && <img src={c.image} alt={c.name} style={{ aspectRatio: '1', objectFit: 'cover', borderRadius: 8, marginBottom: 8, width: '100%' }} />}
                <strong>{c.name}</strong>
              </Link>
            ))}
          </div>
        </section>
      )}
      {featured.items.length > 0 && <section className="section"><div className="row between"><h2>Featured</h2><Link href="/shop?sort=featured" className="small">View all →</Link></div><ProductGrid items={featured.items} /></section>}
      <section className="section"><div className="row between"><h2>New arrivals</h2><Link href="/shop?sort=newest" className="small">View all →</Link></div><ProductGrid items={latest.items} /></section>
      <RecentlyViewed />
    </>
  );
}
