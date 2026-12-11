import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { api, apiOrNull } from '@/lib/server-api';
import { SITE_URL } from '@/lib/config';
import { ProductGrid, CardProduct } from './ProductCard';
import { BuyBox, Variant } from './BuyBox';
import { Reviews } from './Reviews';
import { TrackView } from './RecentlyViewed';

export interface Product {
  id: number; name: string; slug: string; url: string; description: string | null; highlights: string | null; specifications: unknown; image: string | null; images: string[];
  category: { name: string; slug: string } | null; brand: { name: string } | null; breadcrumbs: Array<{ name: string; slug: string }>;
  priceFrom: number; mrpFrom: number; inStock: boolean; ratingAvg: number; ratingCount: number; isFreeShipping: boolean; seo: Record<string, string> | null; variants: Variant[];
}

export async function loadProduct(slug: string) { return apiOrNull<Product>(`catalog/products/${encodeURIComponent(slug)}`); }

export function productMetadata(p: Product | null): Metadata {
  if (!p) return { title: 'Product not found' };
  const title = p.seo?.seoTitle || p.name;
  const description = p.seo?.metaDescription || (p.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  const canonical = p.seo?.canonicalUrlMode === 'manual' && p.seo?.canonicalUrl ? p.seo.canonicalUrl : p.url;
  const image = p.seo?.socialImage || p.image || undefined;
  return { title, description, alternates: { canonical }, robots: p.seo?.robots || undefined,
    openGraph: { title: p.seo?.socialTitle || title, description: p.seo?.socialDescription || description, images: image ? [image] : undefined, type: 'website' } };
}

/** Product page shared by /product/:slug, /product/:cat/:slug and /:category/:product (all legacy URLs). */
export async function ProductView({ slug, legacyPath }: { slug: string; legacyPath: string }) {
  const p = await loadProduct(slug);
  if (!p) {
    const r = await api<{ to: string | null }>('seo/redirect', { query: { path: legacyPath } }).catch(() => ({ to: null }));
    if (r.to) permanentRedirect(r.to);
    notFound();
  }
  const related = await api<CardProduct[]>(`catalog/products/${p.id}/related`).catch(() => [] as CardProduct[]);
  const specs = p.specifications && typeof p.specifications === 'object' ? Object.entries(p.specifications as Record<string, unknown>).filter(([, v]) => v !== null && v !== '') : [];
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, image: [p.image, ...p.images].filter(Boolean), sku: p.variants[0]?.sku,
    description: (p.description ?? '').replace(/<[^>]+>/g, ' ').slice(0, 500), brand: { '@type': 'Brand', name: p.brand?.name ?? 'MrsMuraari' },
    offers: { '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: p.priceFrom, highPrice: Math.max(...p.variants.map((v) => v.buyBox?.price ?? p.priceFrom), p.priceFrom),
      availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url: `${SITE_URL}${p.url}` },
    ...(p.ratingCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: p.ratingAvg, reviewCount: p.ratingCount } } : {}),
  };
  return (
    <div className="section">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <TrackView id={p.id} />
      <div className="crumbs"><span><Link href="/">Home</Link></span>{p.breadcrumbs.map((b) => <span key={b.slug}><Link href={`/shop/category/${b.slug}`}>{b.name}</Link></span>)}<span>{p.name}</span></div>
      <div className="pdp">
        <BuyBox product={{ id: p.id, name: p.name, image: p.image, images: p.images, priceFrom: p.priceFrom, mrpFrom: p.mrpFrom, ratingAvg: p.ratingAvg, ratingCount: p.ratingCount,
          isFreeShipping: p.isFreeShipping, brand: p.brand?.name ?? null }} variants={p.variants} />
      </div>
      <div className="grid grid-2 section">
        <div>
          <h2>Description</h2>
          {p.highlights && <div className="prose" dangerouslySetInnerHTML={{ __html: p.highlights }} />}
          <div className="prose" dangerouslySetInnerHTML={{ __html: p.description ?? '' }} />
        </div>
        {specs.length > 0 && (
          <div><h2>Specifications</h2><table className="t"><tbody>{specs.map(([k, v]) => <tr key={k}><th style={{ width: '40%' }}>{k}</th><td>{String(v)}</td></tr>)}</tbody></table></div>
        )}
      </div>
      <Reviews productId={p.id} avg={p.ratingAvg} count={p.ratingCount} />
      {related.length > 0 && <section className="section"><h2>You may also like</h2><ProductGrid items={related} /></section>}
    </div>
  );
}
