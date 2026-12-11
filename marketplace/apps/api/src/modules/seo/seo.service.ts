import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { StorageService } from '../../common/infra/storage.service';
import { env } from '../../config/env';
import { toNum } from '../../common/money';

const x = (s: unknown) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!));
const strip = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * SEO URLs and feeds, ported from legacy HomeController::sitemap/googleFeed
 * and Common.php product_url()/category_url_slug(): a product lives at
 * /{parent-category-slug or own category slug}/{product-slug}, or
 * /product/{slug} when it has no category.
 */
@Injectable()
export class SeoService {
  private slugMap: { at: number; map: Map<number, string> } | null = null;
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly storage: StorageService) {}

  private base() { return env.webUrl.replace(/\/$/, ''); }

  /** categoryId → URL slug (parent slug when the category has a parent), cached 1h like legacy. */
  async categoryUrlSlugs(): Promise<Map<number, string>> {
    if (this.slugMap && Date.now() - this.slugMap.at < 3600_000) return this.slugMap.map;
    const rows = await this.prisma.category.findMany({ select: { id: true, parentId: true, slug: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const map = new Map(rows.map((r) => [r.id, r.parentId && byId.get(r.parentId) ? byId.get(r.parentId)!.slug : r.slug]));
    this.slugMap = { at: Date.now(), map };
    return map;
  }

  invalidate() { this.slugMap = null; this.bySlug = null; }

  private bySlug: { at: number; map: Map<string, string> } | null = null;

  /** Category slug → URL slug, for list items that only carry their category slug. */
  async urlSlugForCategorySlug(slug: string | null | undefined): Promise<string | null> {
    if (!slug) return null;
    if (!this.bySlug || Date.now() - this.bySlug.at > 3600_000) {
      const rows = await this.prisma.category.findMany({ select: { id: true, parentId: true, slug: true } });
      const byId = new Map(rows.map((r) => [r.id, r]));
      this.bySlug = { at: Date.now(), map: new Map(rows.map((r) => [r.slug, r.parentId && byId.get(r.parentId) ? byId.get(r.parentId)!.slug : r.slug])) };
    }
    return this.bySlug.map.get(slug) ?? slug;
  }

  /** Adds the canonical legacy-compatible `url` to product list items. */
  async withUrls<T extends { slug?: unknown; category?: { slug?: string | null } | null }>(items: T[]): Promise<Array<T & { url: string }>> {
    return Promise.all(items.map(async (i) => {
      const cat = await this.urlSlugForCategorySlug(i.category?.slug ?? null);
      const image = (i as { image?: unknown }).image;
      return { ...i, ...(typeof image === 'string' || image === null ? { image: this.storage.url(image as string | null) } : {}), url: cat ? `/${cat}/${String(i.slug)}` : `/product/${String(i.slug)}` };
    }));
  }

  async productPath(p: { slug: string; categoryId: number | null }) {
    const cat = p.categoryId ? (await this.categoryUrlSlugs()).get(p.categoryId) : undefined;
    return cat ? `/${cat}/${p.slug}` : `/product/${p.slug}`;
  }

  private canonical(seo: unknown, fallback: string) {
    const s = (seo ?? {}) as { canonicalUrl?: string; canonicalUrlMode?: string };
    return s.canonicalUrlMode === 'manual' && s.canonicalUrl ? s.canonicalUrl : fallback;
  }

  async sitemap(): Promise<string> {
    const b = this.base();
    const urls: Array<{ loc: string; lastmod?: string | null; priority: string }> = [
      { loc: `${b}/`, priority: '1.0' }, { loc: `${b}/shop`, priority: '0.9' }, { loc: `${b}/blog`, priority: '0.7' },
    ];
    const cats = await this.prisma.category.findMany({ where: { includeInSitemap: true, status: 'Active' }, select: { slug: true, seo: true, updatedAt: true } });
    for (const c of cats) urls.push({ loc: this.canonical(c.seo, `${b}/shop/category/${c.slug}`), lastmod: day(c.updatedAt), priority: '0.8' });
    const slugs = await this.categoryUrlSlugs();
    let cursor = 0;
    for (;;) {
      const batch = await this.prisma.product.findMany({ where: { id: { gt: cursor }, status: { in: [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK] }, includeInSitemap: true },
        select: { id: true, slug: true, categoryId: true, seo: true, updatedAt: true }, orderBy: { id: 'asc' }, take: 5000 });
      if (!batch.length) break;
      for (const p of batch) {
        const cat = p.categoryId ? slugs.get(p.categoryId) : undefined;
        urls.push({ loc: this.canonical(p.seo, `${b}${cat ? `/${cat}/${p.slug}` : `/product/${p.slug}`}`), lastmod: day(p.updatedAt), priority: '0.7' });
      }
      cursor = batch[batch.length - 1].id;
    }
    const posts = await this.prisma.blog.findMany({ where: { status: 'Published' }, select: { slug: true, updatedAt: true } });
    for (const p of posts) urls.push({ loc: `${b}/blog/${p.slug}`, lastmod: day(p.updatedAt), priority: '0.6' });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) =>
      `<url><loc>${x(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('')}</urlset>`;
  }

  // ── Google Merchant Center helpers (exact legacy keyword rules) ──
  gmcCategory(text: string) {
    const t = text.toLowerCase(); const has = (...w: string[]) => w.some((k) => t.includes(k));
    if (has('saree', 'sari')) return '5434';
    if (has('kurti', 'kurta', 'top', 'tunic', 'shirt')) return '212';
    if (has('lehenga', 'dress', 'gown', 'anarkali')) return '2271';
    if (has('pant', 'bottom', 'palazzo', 'legging', 'trouser')) return '204';
    if (has('skirt')) return '1581';
    if (has('jewel', 'earring', 'necklace', 'bangle', 'bracelet', 'bridal')) return '188';
    if (has('bag', 'handbag', 'clutch', 'purse')) return '6552';
    if (has('home', 'decor', 'kitchen')) return '696';
    return '1604';
  }
  gmcGender(text: string) {
    if (/\b(men|mens|man|boy|boys|groom)\b/i.test(text)) return 'male';
    if (/\b(kid|kids|child|children|baby|toddler|infant|jewel|earring|necklace|bangle|bracelet|bag|handbag|clutch|decor|home)\b/i.test(text)) return 'unisex';
    return 'female';
  }
  gmcAgeGroup(text: string) { return /\b(kid|kids|child|children|baby|toddler|infant|boy|boys|girl|girls)\b/i.test(text) ? 'kids' : 'adult'; }

  private img(u: string | null | undefined): string | null {
    const url = this.storage.url(u ?? null);
    if (!url || /\.svg(\?|$)/i.test(url)) return null;
    return url.startsWith('http') ? url : `${this.base()}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  async googleFeed(): Promise<string> {
    const b = this.base();
    const storeName = (await this.settings.get('store_name')) ?? 'MrsMuraari Collections';
    const slugs = await this.categoryUrlSlugs();
    const items: string[] = [];
    let cursor = 0;
    for (;;) {
      const batch = await this.prisma.product.findMany({
        where: { id: { gt: cursor }, status: { in: [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK] } }, orderBy: { id: 'asc' }, take: 1000,
        include: { category: { select: { name: true, slug: true } }, brand: { select: { name: true } },
          variants: { where: { isActive: true }, include: { offers: { where: { isActive: true, approvalStatus: 'approved' }, orderBy: [{ priority: 'asc' }, { price: 'asc' }], include: { inventory: true } } } } },
      });
      if (!batch.length) break;
      for (const p of batch) {
        const cat = p.categoryId ? slugs.get(p.categoryId) : undefined;
        const link = this.canonical(p.seo, `${b}${cat ? `/${cat}/${p.slug}` : `/product/${p.slug}`}`);
        let desc = strip(p.description || p.highlights || '');
        if (desc.length < 40) desc = `Discover ${p.name} at MrsMuraari Collections. Handcrafted authentic ${p.category?.name || 'ethnic wear'} designed with premium fabrics, intricate detailing, and insured pan-India delivery.`;
        const text = `${p.category?.slug ?? ''} ${p.category?.name ?? ''} ${p.name}`;
        const primary = this.img(p.image) ?? `${b}/assets/images/mrsmuraari_round_logo_500x500.png`;
        const gallery = (Array.isArray(p.images) ? (p.images as string[]) : []).map((i) => this.img(i)).filter((i): i is string => !!i && i !== primary).slice(0, 10);
        const distinct = p.variants.some((v) => v.size || v.color);
        const firstColor = p.variants.find((v) => v.color)?.color ?? null;
        for (const v of distinct ? p.variants : p.variants.slice(0, 1)) {
          const offer = v.offers[0];
          if (!offer) continue;
          const stock = offer.inventory.reduce((s, i) => s + Math.max(0, i.quantity - i.reserved), 0);
          const inStock = stock > 0 && p.status === ProductStatus.ACTIVE;
          const mrp = toNum(offer.mrp); const price = toNum(offer.price);
          const sale = price > 0 && price < mrp;
          const vid = v.legacyId ?? v.id;
          const title = distinct ? `${p.name}${[v.color, v.size].filter(Boolean).length ? ` - ${[v.color, v.size].filter(Boolean).join(' / ')}` : ''}` : p.name;
          items.push(`<item><g:id>${distinct ? `MRS-P${p.id}-V${vid}` : `MRS-P${p.id}`}</g:id>${distinct ? `<g:item_group_id>MRS-P${p.id}</g:item_group_id>` : ''}`
            + `<title>${x(title.slice(0, 150))}</title><description>${x(desc.slice(0, 5000))}</description><link>${x(link)}</link>`
            + `<g:image_link>${x(this.img(v.image) ?? primary)}</g:image_link>${gallery.map((g) => `<g:additional_image_link>${x(g)}</g:additional_image_link>`).join('')}`
            + `<g:availability>${inStock ? 'in_stock' : 'out_of_stock'}</g:availability><g:price>${(sale ? mrp : price || mrp).toFixed(2)} INR</g:price>`
            + `${sale ? `<g:sale_price>${price.toFixed(2)} INR</g:sale_price>` : ''}<g:condition>new</g:condition><g:brand>${x(p.brand?.name || 'MrsMuraari')}</g:brand>`
            + `<g:identifier_exists>no</g:identifier_exists><g:google_product_category>${this.gmcCategory(text)}</g:google_product_category>`
            + `<g:product_type>${x(`MrsMuraari Collections > ${p.category?.name || 'Ethnic Wear'}`)}</g:product_type><g:gender>${this.gmcGender(text)}</g:gender>`
            + `<g:age_group>${this.gmcAgeGroup(text)}</g:age_group><g:color>${x(v.color || firstColor || 'Multicolor')}</g:color><g:size>${x(v.size || 'Free Size')}</g:size>`
            + `${p.weightKg && toNum(p.weightKg) > 0 ? `<g:shipping_weight>${toNum(p.weightKg).toFixed(3)} kg</g:shipping_weight>` : ''}</item>`);
        }
      }
      cursor = batch[batch.length - 1].id;
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0"><channel><title>${x(storeName)}</title><link>${x(b + '/')}</link>`
      + `<description>${x(`${storeName} Official Google Merchant Center Product Feed`)}</description>${items.join('')}</channel></rss>`;
  }

  /** Pinterest RSS: latest 200 active products with an image. */
  async pinterestRss(): Promise<string> {
    const b = this.base();
    const storeName = (await this.settings.get('store_name')) ?? 'MrsMuraari Collections';
    const slugs = await this.categoryUrlSlugs();
    const rows = await this.prisma.product.findMany({ where: { status: ProductStatus.ACTIVE, image: { not: null } }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, name: true, slug: true, categoryId: true, description: true, image: true, priceFrom: true, createdAt: true } });
    const items = rows.map((p) => {
      const cat = p.categoryId ? slugs.get(p.categoryId) : undefined;
      const link = `${b}${cat ? `/${cat}/${p.slug}` : `/product/${p.slug}`}`;
      const img = this.img(p.image);
      return `<item><title>${x(p.name)}</title><link>${x(link)}</link><guid isPermaLink="true">${x(link)}</guid><pubDate>${p.createdAt.toUTCString()}</pubDate>`
        + `<description>${x(`${strip(p.description ?? '').slice(0, 400)}${p.priceFrom ? ` — ₹${toNum(p.priceFrom).toFixed(0)}` : ''}`)}</description>`
        + `${img ? `<enclosure url="${x(img)}" type="image/${/\.png/i.test(img) ? 'png' : /\.webp/i.test(img) ? 'webp' : 'jpeg'}" length="0"/>` : ''}</item>`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${x(storeName)}</title><link>${x(b + '/')}</link><description>${x(storeName)} latest products</description>${items.join('')}</channel></rss>`;
  }

  async resolveRedirect(path: string) {
    const clean = '/' + path.replace(/^\/+/, '').replace(/\/+$/, '');
    const r = await this.prisma.urlRedirect.findUnique({ where: { fromPath: clean } });
    if (!r) return null;
    await this.prisma.urlRedirect.update({ where: { id: r.id }, data: { hits: { increment: 1 } } }).catch(() => undefined);
    return { to: r.toPath, status: r.statusCode };
  }

  /** On-page SEO score for a product (admin helper; mirrors the legacy SEO checklist). */
  async scoreProduct(productId: number) {
    const p = await this.prisma.product.findUniqueOrThrow({ where: { id: productId } });
    const seo = (p.seo ?? {}) as Record<string, string | undefined>;
    const title = seo.seoTitle || seo.title || p.name; const meta = seo.metaDescription || '';
    const desc = strip(p.description ?? ''); const imgs = Array.isArray(p.images) ? p.images.length : 0;
    const checks = [
      { key: 'title_length', ok: title.length >= 30 && title.length <= 60, tip: 'SEO title should be 30–60 characters.' },
      { key: 'meta_length', ok: meta.length >= 120 && meta.length <= 160, tip: 'Meta description should be 120–160 characters.' },
      { key: 'description', ok: desc.split(' ').length >= 80, tip: 'Product description should have at least 80 words.' },
      { key: 'images', ok: !!p.image && imgs >= 2, tip: 'Add a main image and at least 2 gallery images.' },
      { key: 'slug', ok: p.slug.length <= 75 && !/\d{5,}/.test(p.slug), tip: 'Keep the URL slug short and readable.' },
      { key: 'category', ok: !!p.categoryId, tip: 'Assign a category so the product gets a category URL.' },
      { key: 'tags', ok: !!p.tags && p.tags.split(',').length >= 3, tip: 'Add at least 3 tags.' },
    ];
    return { score: Math.round((checks.filter((c) => c.ok).length / checks.length) * 100), checks };
  }

  /** Fill empty SEO fields from product data (no AI call needed). */
  async autofill(productId: number) {
    const p = await this.prisma.product.findUniqueOrThrow({ where: { id: productId }, include: { category: { select: { name: true } } } });
    const seo = { ...((p.seo ?? {}) as Record<string, unknown>) };
    if (!seo.seoTitle) seo.seoTitle = `${p.name}${p.category ? ` | ${p.category.name}` : ''} | MrsMuraari`.slice(0, 60);
    if (!seo.metaDescription) seo.metaDescription = (strip(p.description ?? '') || `Buy ${p.name} online at MrsMuraari Collections. Premium quality, secure payments and pan-India delivery.`).slice(0, 158);
    await this.prisma.product.update({ where: { id: productId }, data: { seo: seo as object } });
    return seo;
  }
}
