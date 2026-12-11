import Link from 'next/link';
import { api } from '@/lib/server-api';
import { BlogGrid, BlogCard } from '@/components/BlogGrid';

export const revalidate = 300;
export const metadata = { title: 'Blog', alternates: { canonical: '/blog' } };
export default async function Blog({ searchParams }: { searchParams: Promise<{ page?: string; category?: string }> }) {
  const sp = await searchParams; const page = Math.max(1, Number(sp.page) || 1);
  const r = await api<{ items: BlogCard[]; total: number; pageSize: number }>('content/blogs', { query: { page, category: sp.category } }).catch(() => ({ items: [], total: 0, pageSize: 24 }));
  const pages = Math.ceil(r.total / r.pageSize);
  return (
    <div className="section">
      <div className="crumbs"><span><Link href="/">Home</Link></span><span>Blog</span></div>
      <h1>Style journal</h1>
      {r.items.length ? <BlogGrid items={r.items} /> : <p className="muted">No articles yet.</p>}
      {pages > 1 && <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
        {page > 1 && <Link className="btn small outline" href={`/blog?page=${page - 1}`}>Previous</Link>}<span className="small">Page {page} of {pages}</span>{page < pages && <Link className="btn small outline" href={`/blog?page=${page + 1}`}>Next</Link>}
      </div>}
    </div>
  );
}
