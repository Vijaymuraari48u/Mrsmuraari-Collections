import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { api, apiOrNull } from '@/lib/server-api';
import { Listing, ListingParams } from '@/components/Listing';

interface Category { id: number; name: string; slug: string; description: string | null; seo: Record<string, string> | null; parent: { name: string; slug: string } | null; children: Array<{ name: string; slug: string }> }

async function load(slug: string) { return apiOrNull<Category>(`catalog/categories/${encodeURIComponent(slug)}`, { revalidate: 300 }); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await load((await params).slug);
  if (!c) return {};
  return { title: c.seo?.seoTitle || c.name, description: c.seo?.metaDescription || c.description?.slice(0, 160) || undefined,
    alternates: { canonical: c.seo?.canonicalUrlMode === 'manual' && c.seo?.canonicalUrl ? c.seo.canonicalUrl : `/shop/category/${c.slug}` } };
}

export default async function CategoryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<ListingParams> }) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) {
    const r = await api<{ to: string | null; status?: number }>('seo/redirect', { query: { path: `/shop/category/${slug}` } }).catch(() => ({ to: null }));
    if (r.to) permanentRedirect(r.to);
    notFound();
  }
  return (
    <div className="section">
      <div className="crumbs"><span><Link href="/">Home</Link></span>{c.parent && <span><Link href={`/shop/category/${c.parent.slug}`}>{c.parent.name}</Link></span>}<span>{c.name}</span></div>
      <h1>{c.name}</h1>
      {c.description && <p className="muted" style={{ maxWidth: 800 }}>{c.description.replace(/<[^>]+>/g, '')}</p>}
      {c.children.length > 0 && <div className="chips" style={{ marginBottom: 16 }}>{c.children.map((s) => <Link key={s.slug} className="chip" href={`/shop/category/${s.slug}`}>{s.name}</Link>)}</div>}
      <Listing basePath={`/shop/category/${c.slug}`} params={await searchParams} category={c.slug} />
    </div>
  );
}
