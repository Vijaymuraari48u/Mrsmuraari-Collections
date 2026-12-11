import Link from 'next/link';
import { api } from '@/lib/server-api';

export const revalidate = 600;
export const metadata = { title: 'All Categories', alternates: { canonical: '/categories' } };
interface Cat { id: number; name: string; slug: string; image: string | null; productCount?: number; children?: Cat[] }

export default async function Categories() {
  const tree = await api<Cat[]>('catalog/categories').catch(() => [] as Cat[]);
  return (
    <div className="section">
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>Categories</span></div>
      <h1>Shop by category</h1>
      <div className="stack" style={{ gap: 28 }}>
        {tree.map((c) => (
          <section key={c.id}>
            <div className="row between"><h2 style={{ margin: 0 }}><Link href={`/shop/category/${c.slug}`}>{c.name}</Link></h2><Link className="small" href={`/shop/category/${c.slug}`}>View all →</Link></div>
            {c.children && c.children.length > 0 && (
              <div className="grid grid-products" style={{ marginTop: 12 }}>
                {c.children.map((s) => (
                  <Link key={s.id} href={`/shop/category/${s.slug}`} className="pcard">
                    <div className="img">{s.image && <img src={s.image} alt={s.name} loading="lazy" />}</div>
                    <div className="body"><div className="name">{s.name}</div>{s.productCount ? <div className="small muted">{s.productCount} products</div> : null}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
