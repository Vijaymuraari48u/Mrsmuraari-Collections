import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus, SellerType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SearchService } from '../search/search.service';
import { InventoryService } from './inventory.service';
import { slugify } from '../../common/util';
import { cleanHtml } from '../../common/html';
import { D, toNum } from '../../common/money';
import { StorageService } from '../../common/infra/storage.service';
import { SeoService } from '../seo/seo.service';

export interface VariantInput { id?: number; sku?: string; size?: string | null; color?: string | null; attributes?: Record<string, unknown>; image?: string | null; images?: string[]; barcode?: string | null; isActive?: boolean }
export interface OfferInput { variantSku: string; mrp: number; price: number; costPrice?: number | null; stock?: number; isActive?: boolean }

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly search: SearchService,
    private readonly inventory: InventoryService,
    private readonly storage: StorageService,
    private readonly seo: SeoService,
  ) {}

  async uniqueSlug(base: string, excludeId?: number): Promise<string> {
    const root = slugify(base);
    let slug = root; let n = 1;
    while (await this.prisma.product.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } })) {
      slug = `${root}-${++n}`;
    }
    return slug;
  }

  /** Recompute denormalised listing fields (priceFrom, mrpFrom, inStock) and reindex. */
  async refreshProduct(productId: number): Promise<void> {
    const offers = await this.prisma.offer.findMany({
      where: { productId, isActive: true, approvalStatus: 'approved', variant: { isActive: true } },
      select: { id: true, price: true, mrp: true },
    });
    const avail = await this.inventory.availableMany(offers.map((o) => o.id));
    const inStockOffers = offers.filter((o) => (avail.get(o.id) ?? 0) > 0);
    const pool = inStockOffers.length ? inStockOffers : offers;
    const cheapest = pool.reduce<(typeof pool)[number] | null>((m, o) => (!m || o.price.lessThan(m.price) ? o : m), null);
    await this.prisma.product.update({
      where: { id: productId },
      data: { priceFrom: cheapest?.price ?? null, mrpFrom: cheapest?.mrp ?? null, inStock: inStockOffers.length > 0 },
    });
    await this.search.queueIndex(productId);
  }

  async refreshRating(productId: number): Promise<void> {
    const agg = await this.prisma.review.aggregate({ where: { productId, status: 'approved' }, _avg: { rating: true }, _count: { _all: true } });
    await this.prisma.product.update({ where: { id: productId }, data: { ratingAvg: D(agg._avg.rating ?? 0).toDecimalPlaces(2), ratingCount: agg._count._all } });
  }

  /** Public product page payload by slug (supports legacy /{category}/{product} URLs). */
  async productDetail(slug: string, storeId: number | null = null) {
    const p = await this.prisma.product.findFirst({
      where: { slug, status: { in: [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK] },
        ...(storeId ? { OR: [{ stores: { none: {} } }, { stores: { some: { storeId, isActive: true } } }] } : {}) },
      include: {
        category: { select: { id: true, name: true, slug: true, parentId: true } }, brand: { select: { name: true, slug: true } },
        variants: { where: { isActive: true }, orderBy: { id: 'asc' } },
        offers: { where: { isActive: true, approvalStatus: 'approved' },
          include: { vendor: { select: { id: true, displayName: true, slug: true, rating: true, status: true } } } },
      },
    });
    if (!p) throw new NotFoundException('Product not found');
    const offers = p.offers.filter((o) => !o.vendor || o.vendor.status === 'APPROVED');
    const avail = await this.inventory.availableMany(offers.map((o) => o.id));
    const variants = p.variants.map((v) => {
      const vo = offers.filter((o) => o.variantId === v.id)
        .map((o) => ({ offerId: o.id, sellerType: o.sellerType, seller: o.vendor ? { name: o.vendor.displayName, slug: o.vendor.slug } : { name: 'MrsMuraari', slug: null },
          price: toNum(o.price), mrp: toNum(o.mrp), stock: avail.get(o.id) ?? 0, handlingDays: o.handlingDays, priority: o.priority }))
        .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.priority - b.priority || a.price - b.price);
      return { id: v.id, sku: v.sku, size: v.size, color: v.color, image: this.storage.url(v.image), images: ((v.images as string[]) ?? []).map((i) => this.storage.url(i)),
        isDefault: v.isDefault, buyBox: vo[0] ?? null, otherOffers: vo.slice(1), stock: vo.reduce((s, o) => s + o.stock, 0) };
    });
    const breadcrumbs: Array<{ name: string; slug: string }> = [];
    let cat: { id: number; name: string; slug: string; parentId: number | null } | null = p.category;
    while (cat) { breadcrumbs.unshift({ name: cat.name, slug: cat.slug }); cat = cat.parentId ? await this.prisma.category.findUnique({ where: { id: cat.parentId }, select: { id: true, name: true, slug: true, parentId: true } }) : null; }
    void this.prisma.product.update({ where: { id: p.id }, data: { viewCount: { increment: 1 } } }).catch(() => undefined);
    return {
      id: p.id, name: p.name, slug: p.slug, url: await this.seo.productPath(p), description: p.description, highlights: p.highlights, specifications: p.specifications,
      attributes: p.attributes, tags: p.tags, status: p.status, image: this.storage.url(p.image),
      images: ((p.images as string[]) ?? []).map((i) => this.storage.url(i)), category: p.category, brand: p.brand, breadcrumbs,
      priceFrom: toNum(p.priceFrom), mrpFrom: toNum(p.mrpFrom), inStock: p.inStock, ratingAvg: toNum(p.ratingAvg), ratingCount: p.ratingCount,
      gstRate: p.gstRate ? toNum(p.gstRate) : null, isFreeShipping: p.isFreeShipping, seo: p.seo, variants,
    };
  }

  async related(productId: number, limit = 8) {
    const p = await this.prisma.product.findUnique({ where: { id: productId }, select: { categoryId: true } });
    if (!p) return [];
    const rows = await this.prisma.product.findMany({
      where: { id: { not: productId }, categoryId: p.categoryId, status: ProductStatus.ACTIVE, inStock: true },
      orderBy: [{ isFeatured: 'desc' }, { viewCount: 'desc' }], take: limit,
      select: { id: true, name: true, slug: true, image: true, priceFrom: true, mrpFrom: true, ratingAvg: true, category: { select: { slug: true } } },
    });
    return this.seo.withUrls(rows.map((r) => ({ ...r, image: this.storage.url(r.image), priceFrom: toNum(r.priceFrom), mrpFrom: toNum(r.mrpFrom), ratingAvg: toNum(r.ratingAvg) })));
  }

  async categoryTree(storeId: number | null = null, navOnly = false) {
    const cats = await this.prisma.category.findMany({
      where: { status: 'Active', ...(navOnly ? { showInNav: true } : {}), ...(storeId ? { OR: [{ storeId: null }, { storeId }] } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, parentId: true, image: true, description: true },
    });
    type Node = (typeof cats)[number] & { children: Node[] };
    const map = new Map<number, Node>(cats.map((c) => [c.id, { ...c, image: this.storage.url(c.image), children: [] }]));
    const roots: Node[] = [];
    for (const n of map.values()) (n.parentId && map.has(n.parentId) ? map.get(n.parentId)!.children : roots).push(n);
    return roots;
  }

  // ─────────── Writes (admin and vendor) ───────────

  /**
   * Create or update a master product with variants and the caller's offers.
   * `seller` decides which offers are written: admins write FIRST_PARTY offers,
   * vendors only ever write offers for their own vendorId.
   */
  async upsertProduct(input: {
    id?: number; name: string; slug?: string; categoryId?: number | null; brandId?: number | null; description?: string | null;
    highlights?: string | null; specifications?: unknown; attributes?: unknown; tags?: string | null; image?: string | null; images?: string[];
    status?: ProductStatus; isFeatured?: boolean; sortOrder?: number | null; hsnCode?: string | null; gstRate?: number | null;
    weightKg?: number | null; lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null; isFreeShipping?: boolean; seo?: unknown;
    variants?: VariantInput[]; offers?: OfferInput[];
  }, seller: { type: 'FIRST_PARTY' } | { type: 'VENDOR'; vendorId: number }, actorId?: number): Promise<number> {
    if (!input.name?.trim()) throw new BadRequestException('Product name is required.');
    if (input.id && seller.type === 'VENDOR') {
      const owned = await this.prisma.product.findFirst({ where: { id: input.id, createdByVendor: seller.vendorId } });
      if (!owned) throw new NotFoundException('Product not found');
    }
    const slug = await this.uniqueSlug(input.slug || input.name, input.id);
    const data: Prisma.ProductUncheckedCreateInput = {
      name: input.name.trim(), slug, categoryId: input.categoryId ?? null, brandId: input.brandId ?? null, description: cleanHtml(input.description),
      highlights: cleanHtml(input.highlights), specifications: (input.specifications ?? undefined) as Prisma.InputJsonValue,
      attributes: (input.attributes ?? undefined) as Prisma.InputJsonValue, tags: input.tags ?? null, image: input.image ?? null,
      images: (input.images ?? []) as Prisma.InputJsonValue,
      status: seller.type === 'VENDOR' && !input.id ? ProductStatus.DRAFT : (input.status ?? ProductStatus.ACTIVE),
      isFeatured: seller.type === 'FIRST_PARTY' ? !!input.isFeatured : false, sortOrder: input.sortOrder ?? null, hsnCode: input.hsnCode ?? null,
      gstRate: input.gstRate ?? null, weightKg: input.weightKg ?? null, lengthCm: input.lengthCm ?? null, widthCm: input.widthCm ?? null,
      heightCm: input.heightCm ?? null, isFreeShipping: !!input.isFreeShipping, seo: (input.seo ?? undefined) as Prisma.InputJsonValue,
      createdById: actorId ?? null, createdByVendor: seller.type === 'VENDOR' ? seller.vendorId : null,
    };

    const productId = await this.prisma.$transaction(async (tx) => {
      const { createdById: _c, createdByVendor: _v, ...rest } = data;
      // Sellers never change moderation status on edit: only admin activates, deactivates or archives.
      const { status: _s, ...sellerUpdatable } = rest;
      const updatable = seller.type === 'VENDOR' ? sellerUpdatable : rest;
      const product = input.id ? await tx.product.update({ where: { id: input.id }, data: updatable }) : await tx.product.create({ data });

      const variants = input.variants?.length ? input.variants : input.id ? [] : [{ sku: `MM-${product.id}`, size: null, color: null }];
      for (const v of variants) {
        const sku = (v.sku || `MM-${product.id}-${slugify([v.size, v.color].filter(Boolean).join('-') || 'default')}`).toUpperCase();
        const clash = await tx.productVariant.findUnique({ where: { sku } });
        if (clash && clash.productId !== product.id) throw new BadRequestException(`SKU ${sku} already belongs to another product.`);
        await tx.productVariant.upsert({
          where: { sku },
          create: { productId: product.id, sku, size: v.size || null, color: v.color || null, attributes: (v.attributes ?? undefined) as Prisma.InputJsonValue, image: v.image ?? null, images: (v.images ?? []) as Prisma.InputJsonValue, barcode: v.barcode ?? null, isDefault: !v.size && !v.color },
          update: { size: v.size || null, color: v.color || null, ...(v.attributes ? { attributes: v.attributes as Prisma.InputJsonValue } : {}), image: v.image ?? null, images: (v.images ?? []) as Prisma.InputJsonValue, barcode: v.barcode ?? null, isActive: v.isActive ?? true },
        });
      }

      for (const o of input.offers ?? []) {
        if (D(o.price).greaterThan(D(o.mrp))) throw new BadRequestException(`Selling price cannot exceed MRP for ${o.variantSku}.`);
        const variant = await tx.productVariant.findFirst({ where: { sku: o.variantSku.toUpperCase(), productId: product.id } });
        if (!variant) throw new BadRequestException(`Unknown variant SKU ${o.variantSku}.`);
        const sellerType = seller.type === 'VENDOR' ? SellerType.VENDOR : SellerType.FIRST_PARTY;
        const vendorId = seller.type === 'VENDOR' ? seller.vendorId : null;
        const existing = await tx.offer.findFirst({ where: { variantId: variant.id, sellerType, vendorId, supplierId: null } });
        const offer = existing
          ? await tx.offer.update({ where: { id: existing.id }, data: { mrp: o.mrp, price: o.price, costPrice: o.costPrice ?? null, isActive: o.isActive ?? true } })
          : await tx.offer.create({ data: { productId: product.id, variantId: variant.id, sellerType, vendorId, mrp: o.mrp, price: o.price,
              costPrice: o.costPrice ?? null, priority: sellerType === SellerType.FIRST_PARTY ? 10 : 50,
              approvalStatus: sellerType === SellerType.VENDOR ? 'pending' : 'approved' } });
        if (o.stock !== undefined) await this.inventory.setQuantity(tx, offer.id, o.stock, seller.type === 'VENDOR' ? 'vendor_edit' : 'admin_edit');
      }
      return product.id;
    });

    await this.refreshProduct(productId);
    return productId;
  }

  async adminList(q: { q?: string; status?: string; categoryId?: number; vendorId?: number; page: number; pageSize: number }) {
    const where: Prisma.ProductWhereInput = {};
    if (q.q) where.OR = [{ name: { contains: q.q } }, { variants: { some: { sku: { contains: q.q } } } }];
    if (q.status) where.status = q.status as ProductStatus;
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.vendorId) where.offers = { some: { vendorId: q.vendorId } };
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { category: { select: { name: true } }, _count: { select: { variants: true, offers: true } } } }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total };
  }

  async adminGet(id: number) {
    const p = await this.prisma.product.findUnique({
      where: { id },
      include: { variants: { include: { offers: { include: { inventory: true, vendor: { select: { displayName: true } }, supplier: { select: { name: true } } } } } }, category: true, brand: true },
    });
    if (!p) throw new NotFoundException();
    // Preview URLs for stored image keys (legacy bare filenames or new storage keys).
    const keys = [p.image, ...((p.images as string[] | null) ?? []), ...p.variants.flatMap((v) => [v.image, ...((v.images as string[] | null) ?? [])])].filter((k): k is string => !!k);
    const previews = Object.fromEntries(keys.map((k) => [k, this.storage.url(k)]));
    return { ...p, previews };
  }

  async bulkAction(ids: number[], action: 'activate' | 'deactivate' | 'archive' | 'feature' | 'unfeature' | 'delete') {
    const data: Prisma.ProductUpdateManyMutationInput | null =
      action === 'activate' ? { status: ProductStatus.ACTIVE } : action === 'deactivate' ? { status: ProductStatus.INACTIVE }
      : action === 'archive' ? { status: ProductStatus.ARCHIVED } : action === 'feature' ? { isFeatured: true }
      : action === 'unfeature' ? { isFeatured: false } : null;
    if (data) await this.prisma.product.updateMany({ where: { id: { in: ids } }, data });
    else {
      // "Delete" archives products that have orders (keeps history intact) and removes the rest.
      const withOrders = new Set((await this.prisma.orderItem.findMany({ where: { productId: { in: ids } }, select: { productId: true }, distinct: ['productId'] })).map((r) => r.productId));
      await this.prisma.product.updateMany({ where: { id: { in: ids.filter((i) => withOrders.has(i)) } }, data: { status: ProductStatus.ARCHIVED } });
      await this.prisma.product.deleteMany({ where: { id: { in: ids.filter((i) => !withOrders.has(i)) } } });
    }
    for (const id of ids) await this.search.queueIndex(id);
    return { affected: ids.length };
  }
}
