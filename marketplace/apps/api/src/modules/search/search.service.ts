import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Client } from '@opensearch-project/opensearch';
import { Prisma, ProductStatus } from '@prisma/client';
import { env } from '../../config/env';
import { SeoService } from '../seo/seo.service';
import { PrismaService } from '../../common/prisma.service';
import { JobsService } from '../../common/infra/jobs.service';
import { toNum } from '../../common/money';

export interface ProductSearchQuery {
  q?: string;
  category?: string;        // category slug (includes descendants)
  brand?: string;           // brand slug
  sizes?: string[];
  colors?: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  supplier?: string;        // supplier code
  sellerType?: 'FIRST_PARTY' | 'VENDOR' | 'SUPPLIER';
  vendor?: string;          // vendor slug
  sort?: 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'popular' | 'rating' | 'featured';
  page?: number;
  pageSize?: number;
  storeId?: number | null;
}

export interface ProductSearchResult {
  items: Array<Record<string, unknown>>;
  total: number;
  page: number;
  pageSize: number;
  facets: Record<string, Array<{ value: string; count: number }>>;
  engine: 'opensearch' | 'mysql';
}

/**
 * Product discovery. OpenSearch is used when OPENSEARCH_URL is configured;
 * MySQL stays the source of truth and is the fallback engine. The catalogue
 * is never loaded into memory — every query is paginated server-side.
 */
@Injectable()
export class SearchService implements OnModuleInit {
  private readonly log = new Logger('Search');
  private readonly client = env.opensearchUrl ? new Client({ node: env.opensearchUrl }) : null;
  private readonly index = `${env.opensearchPrefix}_products`;

  constructor(private readonly prisma: PrismaService, private readonly jobs: JobsService, private readonly seo: SeoService) {}

  async onModuleInit(): Promise<void> {
    this.jobs.register('search.index-product', ({ productId }: { productId: number }) => this.indexProduct(productId));
    this.jobs.register('search.reindex-all', () => this.reindexAll());
    if (this.client) await this.ensureIndex().catch((e) => this.log.warn(`OpenSearch unavailable: ${e.message}`));
  }

  get engine(): 'opensearch' | 'mysql' { return this.client ? 'opensearch' : 'mysql'; }

  /** Call after any change that affects a product's searchable data. */
  queueIndex(productId: number): Promise<void> {
    return this.client ? this.jobs.enqueue('search.index-product', { productId }, { jobId: `idx:${productId}:${Date.now()}` }) : Promise.resolve();
  }

  async search(q: ProductSearchQuery): Promise<ProductSearchResult> {
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(60, Math.max(1, q.pageSize ?? 24));
    let res: ProductSearchResult | null = null;
    if (this.client) {
      try { res = await this.searchOpenSearch(q, page, pageSize); }
      catch (e) { this.log.warn(`OpenSearch query failed, falling back to MySQL: ${(e as Error).message}`); }
    }
    res ??= await this.searchMysql(q, page, pageSize);
    res.items = await this.seo.withUrls(res.items as Array<{ slug?: unknown; category?: { slug?: string | null } | null }>);
    return res;
  }

  async suggest(prefix: string, limit = 8): Promise<string[]> {
    const term = prefix.trim();
    if (term.length < 2) return [];
    if (this.client) {
      try {
        const res: any = await this.client.search({ index: this.index, body: {
          size: limit, _source: ['name'],
          query: { bool: { must: [{ match_phrase_prefix: { name: { query: term } } }], filter: [{ term: { status: 'ACTIVE' } }] } },
        } });
        return res.body.hits.hits.map((h: any) => h._source.name);
      } catch { /* fall through */ }
    }
    const rows = await this.prisma.product.findMany({
      where: { status: ProductStatus.ACTIVE, name: { contains: term } }, select: { name: true }, take: limit, orderBy: { viewCount: 'desc' },
    });
    return rows.map((r) => r.name);
  }

  // ─────────── MySQL engine ───────────

  private async categoryIdsWithDescendants(slug: string): Promise<number[]> {
    const root = await this.prisma.category.findUnique({ where: { slug }, select: { id: true } });
    if (!root) return [-1];
    const all = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
    const ids = new Set([root.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of all) if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
    }
    return [...ids];
  }

  private async searchMysql(q: ProductSearchQuery, page: number, pageSize: number): Promise<ProductSearchResult> {
    const where: Prisma.ProductWhereInput = { status: ProductStatus.ACTIVE };
    const and: Prisma.ProductWhereInput[] = [];
    if (q.q) {
      const words = q.q.trim().split(/\s+/).slice(0, 6);
      for (const w of words) and.push({ OR: [{ name: { contains: w } }, { tags: { contains: w } }, { description: { contains: w } }] });
    }
    if (q.category) where.categoryId = { in: await this.categoryIdsWithDescendants(q.category) };
    if (q.brand) where.brand = { slug: q.brand };
    if (q.inStock) where.inStock = true;
    if (q.minPrice !== undefined || q.maxPrice !== undefined) {
      where.priceFrom = { ...(q.minPrice !== undefined ? { gte: q.minPrice } : {}), ...(q.maxPrice !== undefined ? { lte: q.maxPrice } : {}) };
    }
    if (q.sizes?.length) and.push({ variants: { some: { size: { in: q.sizes }, isActive: true } } });
    if (q.colors?.length) and.push({ variants: { some: { color: { in: q.colors }, isActive: true } } });
    const offerFilter: Prisma.OfferWhereInput = { isActive: true };
    if (q.sellerType) offerFilter.sellerType = q.sellerType;
    if (q.supplier) offerFilter.supplier = { code: q.supplier };
    if (q.vendor) offerFilter.vendor = { slug: q.vendor };
    if (q.sellerType || q.supplier || q.vendor) and.push({ offers: { some: offerFilter } });
    if (q.storeId) and.push({ OR: [{ stores: { none: {} } }, { stores: { some: { storeId: q.storeId, isActive: true } } }] });
    if (and.length) where.AND = and;

    const orderBy: Prisma.ProductOrderByWithRelationInput[] = (() => {
      switch (q.sort) {
        case 'price_asc': return [{ priceFrom: 'asc' }];
        case 'price_desc': return [{ priceFrom: 'desc' }];
        case 'popular': return [{ viewCount: 'desc' }];
        case 'rating': return [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }];
        case 'newest': return [{ createdAt: 'desc' }];
        default: return [{ isFeatured: 'desc' }, { sortOrder: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }];
      }
    })();

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where, orderBy, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, name: true, slug: true, image: true, priceFrom: true, mrpFrom: true, inStock: true,
          ratingAvg: true, ratingCount: true, isFeatured: true, category: { select: { slug: true, name: true } }, brand: { select: { name: true } } },
      }),
      this.prisma.product.count({ where }),
    ]);

    const facets: ProductSearchResult['facets'] = {};
    if (page === 1) {
      const ids = (await this.prisma.product.findMany({ where, select: { id: true }, take: 2000 })).map((p) => p.id);
      if (ids.length) {
        const [sizes, colors] = await Promise.all([
          this.prisma.productVariant.groupBy({ by: ['size'], where: { productId: { in: ids }, size: { not: null }, isActive: true }, _count: { _all: true } }),
          this.prisma.productVariant.groupBy({ by: ['color'], where: { productId: { in: ids }, color: { not: null }, isActive: true }, _count: { _all: true } }),
        ]);
        facets.sizes = sizes.filter((s) => s.size).map((s) => ({ value: s.size!, count: s._count._all }));
        facets.colors = colors.filter((c) => c.color).map((c) => ({ value: c.color!, count: c._count._all }));
      }
    }

    return {
      items: items.map((p) => ({ ...p, priceFrom: toNum(p.priceFrom), mrpFrom: toNum(p.mrpFrom), ratingAvg: toNum(p.ratingAvg) })),
      total, page, pageSize, facets, engine: 'mysql',
    };
  }

  // ─────────── OpenSearch engine ───────────

  private async ensureIndex(): Promise<void> {
    const exists = await this.client!.indices.exists({ index: this.index });
    if (exists.body) return;
    await this.client!.indices.create({ index: this.index, body: {
      settings: { number_of_shards: 1, analysis: { analyzer: { folding: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] } } } },
      mappings: { properties: {
        name: { type: 'text', analyzer: 'folding', fields: { kw: { type: 'keyword' } } },
        description: { type: 'text', analyzer: 'folding' }, tags: { type: 'text', analyzer: 'folding' },
        slug: { type: 'keyword' }, status: { type: 'keyword' }, categoryIds: { type: 'integer' }, categorySlugs: { type: 'keyword' },
        brand: { type: 'keyword' }, sizes: { type: 'keyword' }, colors: { type: 'keyword' }, suppliers: { type: 'keyword' },
        vendors: { type: 'keyword' }, sellerTypes: { type: 'keyword' }, storeIds: { type: 'integer' },
        price: { type: 'scaled_float', scaling_factor: 100 }, mrp: { type: 'scaled_float', scaling_factor: 100 },
        inStock: { type: 'boolean' }, isFeatured: { type: 'boolean' }, rating: { type: 'float' }, ratingCount: { type: 'integer' },
        views: { type: 'integer' }, createdAt: { type: 'date' }, sortOrder: { type: 'integer' },
        image: { type: 'keyword', index: false }, categorySlug: { type: 'keyword' }, categoryName: { type: 'keyword', index: false },
      } },
    } });
  }

  private async buildDoc(productId: number): Promise<Record<string, unknown> | null> {
    const p = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { category: true, brand: true, variants: { where: { isActive: true } }, stores: true,
        offers: { where: { isActive: true }, include: { supplier: true, vendor: true } } },
    });
    if (!p) return null;
    const ancestors: number[] = [];
    const slugs: string[] = [];
    let cat = p.category;
    while (cat) {
      ancestors.push(cat.id); slugs.push(cat.slug);
      cat = cat.parentId ? await this.prisma.category.findUnique({ where: { id: cat.parentId } }) : null;
    }
    return {
      name: p.name, description: (p.description ?? '').replace(/<[^>]+>/g, ' ').slice(0, 5000), tags: p.tags, slug: p.slug,
      status: p.status, categoryIds: ancestors, categorySlugs: slugs, categorySlug: p.category?.slug, categoryName: p.category?.name,
      brand: p.brand?.slug, sizes: [...new Set(p.variants.map((v) => v.size).filter(Boolean))],
      colors: [...new Set(p.variants.map((v) => v.color).filter(Boolean))],
      suppliers: [...new Set(p.offers.map((o) => o.supplier?.code).filter(Boolean))],
      vendors: [...new Set(p.offers.map((o) => o.vendor?.slug).filter(Boolean))],
      sellerTypes: [...new Set(p.offers.map((o) => o.sellerType))], storeIds: p.stores.filter((s) => s.isActive).map((s) => s.storeId),
      price: toNum(p.priceFrom), mrp: toNum(p.mrpFrom), inStock: p.inStock, isFeatured: p.isFeatured, rating: toNum(p.ratingAvg),
      ratingCount: p.ratingCount, views: p.viewCount, createdAt: p.createdAt, sortOrder: p.sortOrder ?? 999999, image: p.image,
    };
  }

  async indexProduct(productId: number): Promise<void> {
    if (!this.client) return;
    const doc = await this.buildDoc(productId);
    if (!doc || doc.status !== ProductStatus.ACTIVE) {
      await this.client.delete({ index: this.index, id: String(productId) }).catch(() => undefined);
      return;
    }
    await this.client.index({ index: this.index, id: String(productId), body: doc });
  }

  async reindexAll(batch = 500): Promise<{ indexed: number; removed: number; engine: 'opensearch' | 'mysql' }> {
    if (!this.client) return { indexed: 0, removed: 0, engine: 'mysql' };
    await this.ensureIndex();
    let cursor = 0; let indexed = 0; let removed = 0;
    for (;;) {
      const ids = await this.prisma.product.findMany({ where: { id: { gt: cursor } }, select: { id: true }, orderBy: { id: 'asc' }, take: batch });
      if (!ids.length) break;
      const body: unknown[] = [];
      for (const { id } of ids) {
        const doc = await this.buildDoc(id);
        if (doc && doc.status === ProductStatus.ACTIVE) { body.push({ index: { _index: this.index, _id: String(id) } }, doc); indexed++; }
        // Products that are no longer live must leave the index, or a full rebuild would keep showing them.
        else { body.push({ delete: { _index: this.index, _id: String(id) } }); removed++; }
      }
      if (body.length) await this.client.bulk({ body: body as any });
      cursor = ids[ids.length - 1].id;
    }
    return { indexed, removed, engine: 'opensearch' };
  }

  private async searchOpenSearch(q: ProductSearchQuery, page: number, pageSize: number): Promise<ProductSearchResult> {
    const filter: unknown[] = [{ term: { status: 'ACTIVE' } }];
    if (q.category) filter.push({ term: { categorySlugs: q.category } });
    if (q.brand) filter.push({ term: { brand: q.brand } });
    if (q.sizes?.length) filter.push({ terms: { sizes: q.sizes } });
    if (q.colors?.length) filter.push({ terms: { colors: q.colors } });
    if (q.supplier) filter.push({ term: { suppliers: q.supplier } });
    if (q.vendor) filter.push({ term: { vendors: q.vendor } });
    if (q.sellerType) filter.push({ term: { sellerTypes: q.sellerType } });
    if (q.inStock) filter.push({ term: { inStock: true } });
    if (q.minPrice !== undefined || q.maxPrice !== undefined) filter.push({ range: { price: { gte: q.minPrice, lte: q.maxPrice } } });
    if (q.storeId) filter.push({ bool: { should: [{ bool: { must_not: { exists: { field: 'storeIds' } } } }, { term: { storeIds: q.storeId } }] } });
    const must = q.q ? [{ multi_match: { query: q.q, fields: ['name^4', 'tags^2', 'description'], fuzziness: 'AUTO', operator: 'and' } }] : [{ match_all: {} }];
    const sort = (() => {
      switch (q.sort) {
        case 'price_asc': return [{ price: 'asc' }];
        case 'price_desc': return [{ price: 'desc' }];
        case 'popular': return [{ views: 'desc' }];
        case 'rating': return [{ rating: 'desc' }, { ratingCount: 'desc' }];
        case 'newest': return [{ createdAt: 'desc' }];
        case 'relevance': return q.q ? ['_score'] : [{ isFeatured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }];
        default: return q.q ? ['_score', { isFeatured: 'desc' }] : [{ isFeatured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }];
      }
    })();
    const res: any = await this.client!.search({ index: this.index, body: <any>{
      from: (page - 1) * pageSize, size: pageSize, track_total_hits: true, query: { bool: { must, filter } }, sort,
      aggs: { sizes: { terms: { field: 'sizes', size: 40 } }, colors: { terms: { field: 'colors', size: 40 } },
        brands: { terms: { field: 'brand', size: 40 } }, suppliers: { terms: { field: 'suppliers', size: 40 } } },
    } });
    const hits = res.body.hits.hits as Array<{ _id: string; _source: any }>;
    const agg = (k: string) => (res.body.aggregations?.[k]?.buckets ?? []).map((b: any) => ({ value: String(b.key), count: b.doc_count }));
    return {
      items: hits.map((h) => ({ id: Number(h._id), name: h._source.name, slug: h._source.slug, image: h._source.image,
        priceFrom: h._source.price, mrpFrom: h._source.mrp, inStock: h._source.inStock, ratingAvg: h._source.rating,
        ratingCount: h._source.ratingCount, isFeatured: h._source.isFeatured,
        category: h._source.categorySlug ? { slug: h._source.categorySlug, name: h._source.categoryName } : null })),
      total: typeof res.body.hits.total === 'number' ? res.body.hits.total : res.body.hits.total.value,
      page, pageSize, engine: 'opensearch',
      facets: { sizes: agg('sizes'), colors: agg('colors'), brands: agg('brands'), suppliers: agg('suppliers') },
    };
  }
}
