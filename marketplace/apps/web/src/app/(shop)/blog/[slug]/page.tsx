import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { api, apiOrNull } from '@/lib/server-api';
import { date } from '@/lib/format';
import { BlogGrid, BlogCard } from '@/components/BlogGrid';

export const revalidate = 300;
interface Post extends BlogCard { content: string | null; seoTitle: string | null; metaDescription: string | null; tags: string | null; related: BlogCard[] }
type P = { params: Promise<{ slug: string }> };
const load = async (slug: string) => apiOrNull<Post>(`content/blogs/${encodeURIComponent(slug)}`, { revalidate: 300 });

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const b = await load((await params).slug);
  if (!b) return { title: 'Article not found' };
  return { title: b.seoTitle || b.title, description: b.metaDescription || b.excerpt || undefined, alternates: { canonical: `/blog/${b.slug}` },
    openGraph: { title: b.seoTitle || b.title, images: b.featuredImage ? [b.featuredImage] : undefined, type: 'article' } };
}

export default async function BlogPost({ params }: P) {
  const { slug } = await params;
  const b = await load(slug);
  if (!b) {
    const r = await api<{ to: string | null }>('seo/redirect', { query: { path: `/blog/${slug}` } }).catch(() => ({ to: null }));
    if (r.to) permanentRedirect(r.to);
    notFound();
  }
  const ld = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: b.title, image: b.featuredImage ?? undefined, datePublished: b.publishedAt, author: { '@type': 'Person', name: b.authorName || 'MrsMuraari' } };
  return (
    <article className="section page-narrow">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="crumbs"><span><Link href="/">Home</Link></span><span><Link href="/blog">Blog</Link></span><span>{b.title}</span></div>
      <h1>{b.title}</h1>
      <div className="small muted">{[b.authorName, date(b.publishedAt), b.category].filter(Boolean).join(' · ')}</div>
      {b.featuredImage && <img src={b.featuredImage} alt="" style={{ width: '100%', borderRadius: 12, margin: '16px 0' }} />}
      <div className="prose" dangerouslySetInnerHTML={{ __html: b.content ?? '' }} />
      {b.related.length > 0 && <section className="section"><h2>Related articles</h2><BlogGrid items={b.related} /></section>}
    </article>
  );
}
