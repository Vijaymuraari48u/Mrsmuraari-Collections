import Link from 'next/link';
import { date } from '@/lib/format';

export interface BlogCard { id: number; title: string; slug: string; excerpt: string | null; featuredImage: string | null; category: string | null; authorName: string | null; publishedAt: string | null }

export function BlogGrid({ items }: { items: BlogCard[] }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 20 }}>
      {items.map((b) => (
        <Link key={b.id} href={`/blog/${b.slug}`} className="card" style={{ overflow: 'hidden', color: 'inherit' }}>
          {b.featuredImage && <img src={b.featuredImage} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover' }} />}
          <div style={{ padding: 14 }}>
            {b.category && <span className="badge">{b.category}</span>}
            <h3 style={{ margin: '8px 0 6px' }}>{b.title}</h3>
            {b.excerpt && <p className="small muted" style={{ margin: 0 }}>{b.excerpt.slice(0, 160)}</p>}
            <div className="small muted" style={{ marginTop: 8 }}>{date(b.publishedAt)}</div>
          </div>
        </Link>
      ))}
    </div>
  );
}
