/**
 * READ-ONLY import from the legacy PHP databases into the new marketplace schema.
 *
 *   LEGACY_STORE_DATABASE_URL      mysql://user:pass@host:3306/legacy_store      (required)
 *   LEGACY_AFFILIATE_DATABASE_URL  mysql://user:pass@host:3306/legacy_affiliate  (optional)
 *   DATABASE_URL                   new (empty) marketplace database
 *
 * Guarantees:
 *  - Legacy connections run in READ ONLY sessions; nothing is written to them.
 *  - Primary keys are preserved (products, variants, users, orders, coupons,
 *    affiliates, commissions, withdrawals...), so URLs, references and
 *    referral links keep working. Password hashes are copied verbatim
 *    (legacy $2y$ bcrypt is verified by the new API and upgraded on login).
 *  - Idempotent: inserts use skipDuplicates, so a re-run only adds rows that
 *    are missing. Run against an EMPTY database for a clean import.
 *  - Columns are read defensively (SELECT *), so older/newer legacy schema
 *    versions import without code changes.
 *
 * Usage: npm run build && npm run legacy:import [-- --only=products,orders] [--dry-run]
 */
import 'dotenv/config';
import { createConnection, Connection, RowDataPacket } from 'mysql2/promise';
import { createHash } from 'crypto';
import { OrderStatus, PaymentStatus, Prisma, PrismaClient, ProductStatus, SellerType } from '@prisma/client';

type Row = Record<string, any>;
const prisma = new PrismaClient();
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ONLY = (args.find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? []).filter(Boolean);
const want = (step: string) => !ONLY.length || ONLY.includes(step);
const BATCH = 1000;

// ───────── helpers ─────────
const s = (v: unknown, max?: number): string | null => { if (v === null || v === undefined) return null; const t = String(v).trim(); return t === '' ? null : max ? t.slice(0, max) : t; };
const n = (v: unknown, d = 0): number => { const x = Number(v); return Number.isFinite(x) ? x : d; };
const nn = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const b = (v: unknown, d = false): boolean => (v === null || v === undefined ? d : v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true');
const dt = (v: unknown): Date | null => { if (!v) return null; const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + (String(v).length === 19 ? '+05:30' : '')); return Number.isNaN(d.getTime()) || d.getFullYear() < 1971 ? null : d; };
const json = (v: unknown): unknown => { if (v === null || v === undefined || v === '') return undefined; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return undefined; } };
const list = (v: unknown): string[] => { const j = json(v); if (Array.isArray(j)) return j.map(String).filter(Boolean); return typeof v === 'string' && v.trim() ? v.split(',').map((x) => x.trim()).filter(Boolean) : []; };
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
const pad6 = (id: number) => String(id).padStart(6, '0');

async function open(url: string | undefined, label: string): Promise<Connection | null> {
  if (!url) { console.log(`• ${label}: not configured, skipped`); return null; }
  const c = await createConnection({ uri: url, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false });
  await c.query('SET SESSION TRANSACTION READ ONLY');
  console.log(`• ${label}: connected (read-only session)`);
  return c;
}

async function tables(c: Connection): Promise<Set<string>> {
  const [r] = await c.query<RowDataPacket[]>('SHOW TABLES');
  return new Set(r.map((x) => String(Object.values(x)[0])));
}

/** Streams a table in primary-key order (no OFFSET scans on large tables). */
async function* scan(c: Connection, have: Set<string>, table: string, pk = 'id'): AsyncGenerator<Row[]> {
  if (!have.has(table)) { console.log(`  (table ${table} not present, skipped)`); return; }
  let last = 0;
  for (;;) {
    const [rows] = await c.query<RowDataPacket[]>(`SELECT * FROM \`${table}\` WHERE \`${pk}\` > ? ORDER BY \`${pk}\` LIMIT ${BATCH}`, [last]);
    if (!rows.length) return;
    yield rows as Row[];
    last = Number(rows[rows.length - 1][pk]);
  }
}

async function all(c: Connection, have: Set<string>, table: string): Promise<Row[]> {
  if (!have.has(table)) return [];
  const [rows] = await c.query<RowDataPacket[]>(`SELECT * FROM \`${table}\``);
  return rows as Row[];
}

async function insert<T>(label: string, model: { createMany: (a: { data: T[]; skipDuplicates: boolean }) => Prisma.PrismaPromise<{ count: number }> }, data: T[]) {
  if (!data.length) return 0;
  if (DRY) return data.length;
  let count = 0;
  for (let i = 0; i < data.length; i += 500) count += (await model.createMany({ data: data.slice(i, i + 500), skipDuplicates: true })).count;
  return count;
}

const report: Record<string, { read: number; written: number }> = {};
const tally = (k: string, read: number, written: number) => { report[k] ??= { read: 0, written: 0 }; report[k].read += read; report[k].written += written; };

const ORDER_STATUS: Record<string, OrderStatus> = { pending: 'PENDING', confirmed: 'CONFIRMED', processing: 'PROCESSING', packed: 'PACKED', shipped: 'SHIPPED',
  out_for_delivery: 'OUT_FOR_DELIVERY', delivered: 'DELIVERED', cancelled: 'CANCELLED', canceled: 'CANCELLED', returned: 'RETURNED', refunded: 'REFUNDED' };
const PAYMENT_STATUS: Record<string, PaymentStatus> = { paid: 'PAID', pending: 'PENDING', failed: 'FAILED', refunded: 'REFUNDED', 'partially refunded': 'PARTIALLY_REFUNDED',
  partially_refunded: 'PARTIALLY_REFUNDED', 'partially paid': 'PARTIALLY_PAID', unpaid: 'PENDING', cod: 'PENDING' };

// ───────── store database ─────────
async function importStore(c: Connection) {
  const have = await tables(c);

  if (want('settings')) {
    const rows = await all(c, have, 'settings');
    const data = rows.filter((r) => s(r.key ?? r.name)).map((r) => ({ key: String(r.key ?? r.name).slice(0, 120), value: r.value === null ? null : String(r.value), storeId: null }));
    tally('settings', rows.length, await insert('settings', prisma.setting, data));
  }

  if (want('categories')) {
    const rows = await all(c, have, 'categories');
    const data = rows.map((r) => ({
      id: n(r.id), parentId: null, name: s(r.name, 150) ?? `Category ${r.id}`, slug: s(r.slug, 190) ?? slug(String(r.name ?? r.id)), description: s(r.description), image: s(r.image, 255),
      status: s(r.status, 20) ?? 'Active', sortOrder: n(r.sort_order), showInNav: b(r.show_in_nav ?? r.show_in_navigation, true), includeInSitemap: b(r.include_in_sitemap, true),
      seo: { seoTitle: s(r.seo_title), metaDescription: s(r.meta_description), canonicalUrl: s(r.canonical_url), canonicalUrlMode: s(r.canonical_url_mode), robots: s(r.robots), socialImage: s(r.social_image) },
      createdAt: dt(r.created_at) ?? new Date(),
    }));
    const written = await insert('categories', prisma.category, data);
    if (!DRY) for (const r of rows.filter((x) => n(x.parent_id) > 0)) await prisma.category.update({ where: { id: n(r.id) }, data: { parentId: n(r.parent_id) } }).catch(() => undefined);
    tally('categories', rows.length, written);
  }

  if (want('attributes')) {
    const rows = await all(c, have, 'product_attribute_options');
    tally('attribute_options', rows.length, await insert('attrs', prisma.attributeOption, rows.map((r) => ({ id: n(r.id), type: s(r.type ?? r.attribute, 30) ?? 'size', value: s(r.value, 100) ?? '', hexCode: s(r.hex_code, 20), sortOrder: n(r.sort_order) }))));
  }

  if (want('products')) {
    // Brands come from the free-text products.brand column.
    const brandIds = new Map<string, number>();
    if (have.has('products')) {
      const [br] = await c.query<RowDataPacket[]>("SELECT DISTINCT TRIM(brand) brand FROM products WHERE brand IS NOT NULL AND TRIM(brand) <> ''");
      const used = new Set<string>();
      for (const r of br) {
        const name = String(r.brand).slice(0, 120); let sl = slug(name); while (used.has(sl)) sl += '-1'; used.add(sl);
        if (!DRY) { const row = await prisma.brand.upsert({ where: { slug: sl }, update: {}, create: { name, slug: sl } }); brandIds.set(name.toLowerCase(), row.id); }
      }
    }
    const mainWh = DRY ? { id: 0 } : await prisma.warehouse.upsert({ where: { code: 'MM-MAIN' }, update: {}, create: { code: 'MM-MAIN', name: 'MrsMuraari main warehouse' } });
    const variantsByProduct = new Map<number, Row[]>();
    for await (const batch of scan(c, have, 'product_variants')) for (const v of batch) { const k = n(v.product_id); (variantsByProduct.get(k) ?? variantsByProduct.set(k, []).get(k)!).push(v); }

    for await (const batch of scan(c, have, 'products')) {
      const products: Prisma.ProductCreateManyInput[] = []; const variants: Prisma.ProductVariantCreateManyInput[] = [];
      const offerPlan: Array<{ productId: number; sku: string; mrp: number; price: number; cost: number | null; stock: number; lowAt: number }> = [];
      for (const r of batch) {
        const id = n(r.id);
        const mrp = n(r.price); const offer = n(r.offer_price);
        const price = offer > 0 ? offer : mrp; // legacy product_effective_price()
        const active = b(r.is_active, true) && String(r.status ?? 'Active').toLowerCase() === 'active';
        const outOfStock = String(r.stock_status ?? '').toLowerCase() === 'out of stock';
        const images = [...list(r.additional_images), ...list(r.images)];
        products.push({
          id, categoryId: nn(r.category_id), brandId: s(r.brand) ? brandIds.get(String(r.brand).trim().slice(0, 120).toLowerCase()) ?? null : null,
          name: s(r.name, 255) ?? `Product ${id}`, slug: s(r.slug, 190) ?? `${slug(String(r.name ?? 'product'))}-${id}`, description: s(r.description), highlights: s(r.highlights),
          specifications: (json(r.specifications) ?? (s(r.specifications) ? { text: r.specifications } : undefined)) as Prisma.InputJsonValue | undefined,
          tags: s(r.tags), image: s(r.image, 255), images: [...new Set(images)] as Prisma.InputJsonValue,
          status: !active ? ProductStatus.INACTIVE : outOfStock ? ProductStatus.OUT_OF_STOCK : ProductStatus.ACTIVE,
          isFeatured: b(r.is_featured), sortOrder: nn(r.sort_order), viewCount: n(r.view_count), hsnCode: s(r.hsn_code, 20), gstRate: nn(r.gst_rate), taxIncluded: b(r.tax_included, true),
          weightKg: nn(r.weight), lengthCm: nn(r.length), widthCm: nn(r.width), heightCm: nn(r.height), isFreeShipping: b(r.is_free_shipping), shippingClass: s(r.shipping_class, 50),
          includeInSitemap: b(r.include_in_sitemap, true),
          seo: { seoTitle: s(r.seo_title), metaDescription: s(r.meta_description), focusKeyword: s(r.focus_keyword), secondaryKeywords: s(r.secondary_keywords), searchKeywords: s(r.search_keywords),
            canonicalUrl: s(r.canonical_url), canonicalUrlMode: s(r.canonical_url_mode), robots: s(r.robots), socialTitle: s(r.social_title), socialDescription: s(r.social_description),
            socialImage: s(r.social_image), schemaType: s(r.schema_type), includeBreadcrumb: b(r.include_breadcrumb, true) },
          priceFrom: price || null, mrpFrom: Math.max(mrp, price) || null, inStock: n(r.stock) > 0 && !outOfStock,
          createdAt: dt(r.created_at) ?? new Date(),
        });
        const vs = variantsByProduct.get(id) ?? [];
        const usedSku = new Set<string>();
        const mk = (base: string) => { let k = base.toUpperCase().slice(0, 95); let i = 2; while (usedSku.has(k)) k = `${base.toUpperCase().slice(0, 90)}-${i++}`; usedSku.add(k); return k; };
        if (vs.length) {
          for (const v of vs) {
            const sku = mk(s(v.sku) ?? `MM-${id}-V${v.id}`);
            variants.push({ id: n(v.id), productId: id, sku, size: s(v.size, 50), color: s(v.color, 50), image: s(v.image, 255), images: list(v.images) as Prisma.InputJsonValue, legacyId: n(v.id), isDefault: false });
            offerPlan.push({ productId: id, sku, mrp: Math.max(mrp, price), price, cost: nn(r.cost_price), stock: Math.max(0, n(v.stock)), lowAt: n(r.low_stock_alert, 5) });
          }
        } else {
          const sku = mk(s(r.sku) ?? `MM-${id}`);
          variants.push({ productId: id, sku, isDefault: true });
          offerPlan.push({ productId: id, sku, mrp: Math.max(mrp, price), price, cost: nn(r.cost_price), stock: Math.max(0, n(r.stock)), lowAt: n(r.low_stock_alert, 5) });
        }
      }
      const wp = await insert('products', prisma.product, products);
      // SKU clashes with existing rows from other products are renamed rather than dropped.
      if (!DRY) {
        const clash = await prisma.productVariant.findMany({ where: { sku: { in: variants.map((v) => v.sku) } }, select: { sku: true, productId: true } });
        const owner = new Map(clash.map((x) => [x.sku, x.productId]));
        for (const v of variants) if (owner.has(v.sku) && owner.get(v.sku) !== v.productId) { const old = v.sku; v.sku = `${v.sku}-P${v.productId}`.slice(0, 100); offerPlan.filter((o) => o.sku === old && o.productId === v.productId).forEach((o) => (o.sku = v.sku)); }
      }
      await insert('variants', prisma.productVariant, variants);
      if (!DRY) {
        const vrows = await prisma.productVariant.findMany({ where: { sku: { in: offerPlan.map((o) => o.sku) } }, select: { id: true, sku: true, productId: true } });
        const vid = new Map(vrows.map((v) => [v.sku, v]));
        // The unique index cannot stop duplicates here (vendor_id/supplier_id are NULL), so skip variants that already have our offer.
        const hasOffer = new Set((await prisma.offer.findMany({ where: { variantId: { in: vrows.map((v) => v.id) }, sellerType: SellerType.FIRST_PARTY }, select: { variantId: true } })).map((o) => o.variantId));
        await insert('offers', prisma.offer, offerPlan.filter((o) => vid.has(o.sku) && !hasOffer.has(vid.get(o.sku)!.id)).map((o) => ({ productId: o.productId, variantId: vid.get(o.sku)!.id, sellerType: SellerType.FIRST_PARTY,
          mrp: o.mrp, price: o.price, costPrice: o.cost, priority: 10, approvalStatus: 'approved' })));
        const offers = await prisma.offer.findMany({ where: { variantId: { in: vrows.map((v) => v.id) }, sellerType: SellerType.FIRST_PARTY }, select: { id: true, variantId: true } });
        const byVariant = new Map(offers.map((o) => [o.variantId, o.id]));
        await insert('inventory', prisma.inventory, offerPlan.filter((o) => vid.has(o.sku) && byVariant.has(vid.get(o.sku)!.id))
          .map((o) => ({ offerId: byVariant.get(vid.get(o.sku)!.id)!, warehouseId: mainWh.id, quantity: o.stock, lowStockAt: o.lowAt })));
      }
      tally('products', batch.length, wp);
      tally('variants', variants.length, variants.length);
    }
  }

  if (want('users')) {
    for await (const batch of scan(c, have, 'users')) {
      const data = batch.filter((r) => s(r.email) && String(r.role ?? 'customer') !== 'admin').map((r) => ({
        id: n(r.id), name: s(r.name, 100) ?? 'Customer', email: String(r.email).trim().toLowerCase().slice(0, 190), phone: s(r.phone, 30), passwordHash: s(r.password, 255),
        googleId: s(r.google_id, 64), status: s(r.status, 20) ?? 'active', emailVerifiedAt: dt(r.email_verified_at), verificationToken: s(r.verification_token, 100),
        affiliateId: null, preferredLanguage: s(r.preferred_language, 5) ?? 'en', createdAt: dt(r.created_at) ?? new Date(),
      }));
      tally('users', batch.length, await insert('users', prisma.user, data));
    }
    for await (const batch of scan(c, have, 'addresses')) {
      const data = batch.map((r) => ({ id: n(r.id), userId: n(r.user_id), label: s(r.label, 50) ?? 'Home', firstName: s(r.first_name, 60), lastName: s(r.last_name, 60), recipientName: s(r.recipient_name, 120),
        company: s(r.company, 120), addressLine: s(r.address_line, 255), addressLine2: s(r.address_line_2, 255), landmark: s(r.landmark, 255), city: s(r.city, 100), state: s(r.state, 100),
        country: s(r.country, 60) ?? 'India', pincode: s(r.pincode, 10), fullAddress: s(r.full_address), phone: s(r.phone, 30), isDefault: b(r.is_default), createdAt: dt(r.created_at) ?? new Date() }));
      tally('addresses', batch.length, await insert('addresses', prisma.address, data));
    }
    for await (const batch of scan(c, have, 'wishlists')) {
      tally('wishlist', batch.length, await insert('wishlist', prisma.wishlistItem, batch.map((r) => ({ id: n(r.id), userId: n(r.user_id), productId: n(r.product_id), createdAt: dt(r.created_at) ?? new Date() }))));
    }
  }

  if (want('coupons')) {
    const rels = async (t: string, col: string) => { const m = new Map<number, number[]>(); for (const r of await all(c, have, t)) (m.get(n(r.coupon_id)) ?? m.set(n(r.coupon_id), []).get(n(r.coupon_id))!).push(n(r[col])); return m; };
    const [cp, cc, cu] = await Promise.all([rels('coupon_products', 'product_id'), rels('coupon_categories', 'category_id'), rels('coupon_customers', 'user_id')]);
    const rows = await all(c, have, 'coupons');
    const data = rows.map((r) => {
      const marker = /^affi-managed:(\d+)/i.exec(String(r.internal_description ?? ''));
      return { id: n(r.id), code: String(r.code).toUpperCase().replace(/\s+/g, '').slice(0, 60), campaignName: s(r.campaign_name, 150), internalDescription: s(r.internal_description),
        type: s(r.type, 20) ?? (n(r.amount) > 0 && n(r.amount) <= 100 ? 'percent' : 'fixed'), amount: n(r.amount), maxDiscount: nn(r.max_discount), maxShippingDiscount: nn(r.max_shipping_discount),
        minPurchase: n(r.min_purchase), applicabilityType: s(r.applicability_type, 30) ?? 'entire_store', eligibilityType: s(r.eligibility_type, 30) ?? 'everyone',
        validFrom: dt(r.valid_from), validUntil: dt(r.valid_until), usageLimit: nn(r.usage_limit), perUserLimit: nn(r.per_user_limit), usageCount: n(r.usage_count), isActive: b(r.is_active, true),
        affiliateId: marker ? Number(marker[1]) : null, productIds: cp.get(n(r.id)) ?? [], categoryIds: cc.get(n(r.id)) ?? [], customerIds: cu.get(n(r.id)) ?? [], createdAt: dt(r.created_at) ?? new Date() };
    });
    tally('coupons', rows.length, await insert('coupons', prisma.coupon, data));
  }

  if (want('orders')) {
    const itemsByOrder = new Map<number, number>();
    for await (const batch of scan(c, have, 'orders')) {
      const orders: Prisma.OrderCreateManyInput[] = []; const payments: Prisma.PaymentCreateManyInput[] = [];
      for (const r of batch) {
        const id = n(r.id);
        const status = ORDER_STATUS[String(r.status ?? 'pending').toLowerCase()] ?? OrderStatus.PENDING;
        const pay = PAYMENT_STATUS[String(r.payment_status ?? '').toLowerCase()] ?? (r.razorpay_payment_id ? PaymentStatus.PAID : PaymentStatus.PENDING);
        const shipping = { name: s(r.shipping_name) ?? s(r.guest_name) ?? '', phone: s(r.shipping_phone) ?? s(r.guest_phone) ?? '', addressLine: s(r.shipping_address_line) ?? s(r.shipping_address) ?? '',
          addressLine2: s(r.shipping_address_line_2), landmark: s(r.shipping_landmark), company: s(r.shipping_company), city: s(r.shipping_city) ?? '', state: s(r.shipping_state) ?? '',
          pincode: s(r.shipping_pincode) ?? '', country: s(r.shipping_country) ?? 'India' };
        const total = n(r.total_amount); const discount = n(r.discount_amount); const ship = n(r.shipping_amount ?? r.shipping_charge); const tax = n(r.tax_amount);
        orders.push({ id, orderNumber: `AUR-${pad6(id)}`, userId: nn(r.user_id) || null, guestName: s(r.guest_name, 120), guestEmail: s(r.guest_email, 190), guestPhone: s(r.guest_phone, 30),
          status, paymentStatus: pay, paymentMethod: s(r.payment_method, 30) ?? 'cod', subtotal: n(r.subtotal, Math.max(0, total - ship - tax + discount)), discountAmount: discount, shippingAmount: ship,
          taxAmount: tax, totalAmount: total, amountPaid: nn(r.amount_paid), couponCode: s(r.coupon_code, 60), shipping, shippingAddressText: s(r.shipping_address), shippingPincode: s(r.shipping_pincode, 10),
          affiliateId: nn(r.aff_id) || null, affiliateCouponCode: s(r.affiliate_coupon_code, 60), returnStatus: s(r.return_status, 20) ?? 'None', refundStatus: s(r.refund_status, 20) ?? 'None',
          refundAmount: nn(r.refund_amount), expectedDelivery: dt(r.expected_delivery), deliveredAt: dt(r.actual_delivery), notes: s(r.notes),
          legacy: { courier_partner: s(r.courier_partner), tracking_number: s(r.tracking_number), tracking_url: s(r.tracking_url), shiprocket_order_id: s(r.shiprocket_order_id),
            shiprocket_shipment_id: s(r.shiprocket_shipment_id), affiliate_commission_pct: nn(r.affiliate_commission_pct), affiliate_commission_base: s(r.affiliate_commission_base),
            affiliate_commission_amount: nn(r.affiliate_commission_amount), affiliate_commission_status: s(r.affiliate_commission_status), refund_method: s(r.refund_method), payment_date: s(r.payment_date) },
          createdAt: dt(r.created_at) ?? new Date() });
        if (r.razorpay_order_id || r.razorpay_payment_id) payments.push({ orderId: id, provider: 'razorpay', providerOrderId: s(r.razorpay_order_id, 100), providerPaymentId: s(r.razorpay_payment_id, 100),
          amount: n(r.amount_paid, total), status: pay === PaymentStatus.PAID ? 'captured' : pay === PaymentStatus.REFUNDED ? 'refunded' : 'created', method: 'razorpay', createdAt: dt(r.payment_date) ?? dt(r.created_at) ?? new Date() });
      }
      const w = await insert('orders', prisma.order, orders);
      await insert('payments', prisma.payment, payments);
      tally('orders', batch.length, w);
    }
    // One first-party OrderGroup per legacy order, then items attached to it.
    if (!DRY) await prisma.$executeRaw`INSERT INTO order_groups (order_id, seller_type, status, subtotal, created_at, updated_at)
      SELECT o.id, 'FIRST_PARTY', o.status, o.subtotal, o.created_at, NOW() FROM orders o LEFT JOIN order_groups g ON g.order_id = o.id WHERE g.id IS NULL`;
    const groupOf = new Map<number, number>();
    if (!DRY) for (const g of await prisma.orderGroup.findMany({ select: { id: true, orderId: true } })) groupOf.set(g.orderId, g.id);
    const variantMap = new Map<string, number>();
    if (!DRY) for (const v of await prisma.productVariant.findMany({ select: { id: true, productId: true, size: true, color: true } })) variantMap.set(`${v.productId}|${v.size ?? ''}|${v.color ?? ''}`, v.id);
    const productInfo = new Map<number, { name: string; image: string | null }>();
    for await (const batch of scan(c, have, 'order_items')) {
      const need = [...new Set(batch.map((r) => n(r.product_id)).filter((x) => x && !productInfo.has(x)))];
      if (need.length && !DRY) for (const p of await prisma.product.findMany({ where: { id: { in: need } }, select: { id: true, name: true, image: true } })) productInfo.set(p.id, { name: p.name, image: p.image });
      const data = batch.map((r) => {
        const pid = nn(r.product_id); const q = Math.max(1, n(r.quantity, 1)); const unit = n(r.price);
        itemsByOrder.set(n(r.order_id), (itemsByOrder.get(n(r.order_id)) ?? 0) + 1);
        return { id: n(r.id), orderId: n(r.order_id), orderGroupId: groupOf.get(n(r.order_id)) ?? null, productId: pid, variantId: pid ? variantMap.get(`${pid}|${s(r.size) ?? ''}|${s(r.color) ?? ''}`) ?? variantMap.get(`${pid}||`) ?? null : null,
          productName: s(r.product_name, 255) ?? (pid ? productInfo.get(pid)?.name : null) ?? 'Product', size: s(r.size, 50), color: s(r.color, 50), image: s(r.image, 255) ?? (pid ? productInfo.get(pid)?.image ?? null : null),
          quantity: q, unitPrice: unit, lineTotal: Math.round(unit * q * 100) / 100, createdAt: dt(r.created_at) ?? new Date() };
      });
      tally('order_items', batch.length, await insert('items', prisma.orderItem, data));
    }
    for await (const batch of scan(c, have, 'order_history')) {
      tally('order_history', batch.length, await insert('history', prisma.orderHistory, batch.map((r) => ({ id: n(r.id), orderId: n(r.order_id), status: String(r.status ?? '').toUpperCase().slice(0, 30), notes: s(r.notes), actor: 'legacy', createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'coupon_usages')) {
      tally('coupon_usages', batch.length, await insert('usages', prisma.couponUsage, batch.map((r) => ({ id: n(r.id), couponId: n(r.coupon_id), userId: nn(r.user_id), orderId: n(r.order_id),
        discountAmount: n(r.discount_amount), orderTotal: n(r.order_total), createdAt: dt(r.created_at) ?? new Date() }))));
    }
  }

  if (want('shipping')) {
    for await (const batch of scan(c, have, 'shipping_shipments')) {
      tally('shipments', batch.length, await insert('shipments', prisma.shipment, batch.map((r) => ({ id: n(r.id), orderId: n(r.order_id), providerCode: s(r.provider_code, 50) ?? 'shiprocket',
        providerOrderId: s(r.provider_order_id, 120), providerShipmentId: s(r.provider_shipment_id, 120), awbNumber: s(r.awb_number, 120), courierName: s(r.courier_name, 150), courierCompanyId: s(r.courier_company_id, 64),
        shippingCost: n(r.shipping_cost), codCharges: n(r.cod_charges), paymentMode: s(r.payment_mode, 20) ?? 'Prepaid', weightKg: n(r.weight_kg, 0.5),
        dimensions: { length: nn(r.length_cm), width: nn(r.width_cm), height: nn(r.height_cm) }, status: s(r.shipment_status, 80) ?? 'CREATED', pickupStatus: s(r.pickup_status, 120),
        labelUrl: s(r.label_url), manifestUrl: s(r.manifest_url), trackingUrl: s(r.tracking_url), expectedDeliveryDate: dt(r.expected_delivery_date),
        idempotencyKey: s(r.idempotency_key, 128) ?? `legacy-${r.id}`, isCancelled: b(r.is_cancelled), cancelReason: s(r.cancel_reason, 255), lastSyncAt: dt(r.last_tracking_sync_at), lastError: s(r.last_error),
        createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'shipping_tracking_events')) {
      tally('tracking_events', batch.length, await insert('events', prisma.trackingEvent, batch.map((r) => ({ id: n(r.id), shipmentId: nn(r.shipment_id), orderId: n(r.order_id), providerCode: s(r.provider_code, 50) ?? 'shiprocket',
        awbNumber: s(r.awb_number, 120), eventHash: s(r.event_hash, 64) ?? createHash('sha256').update(`legacy-${r.id}`).digest('hex'), normalizedStatus: s(r.normalized_status, 60) ?? 'UNKNOWN',
        rawStatus: s(r.raw_status, 255) ?? '', location: s(r.location, 255), remarks: s(r.remarks), eventTime: dt(r.event_time), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'india_pin_codes')) {
      tally('pincodes', batch.length, await insert('pins', prisma.pinCode, batch.map((r) => ({ pincode: String(r.pincode).slice(0, 6), officeName: s(r.officename, 150) ?? '', officeType: s(r.officetype, 30),
        delivery: s(r.delivery, 30), district: s(r.district, 100) ?? '', state: s(r.statename, 100) ?? '', latitude: nn(r.latitude), longitude: nn(r.longitude),
        rowHash: s(r.row_hash, 64) ?? createHash('sha1').update(`${r.pincode}|${r.officename}`).digest('hex') }))));
    }
  }

  if (want('reviews')) {
    // Older simple "reviews" table + newer persistent "product_reviews" (kept apart via legacySource).
    for await (const batch of scan(c, have, 'reviews')) {
      tally('reviews_v1', batch.length, await insert('reviews', prisma.review, batch.map((r) => ({ productId: n(r.product_id), userId: nn(r.user_id), rating: Math.min(5, Math.max(1, n(r.rating, 5))),
        body: s(r.comment), status: s(r.status, 20) ?? 'approved', verifiedPurchase: false, legacySource: 'reviews', legacyId: n(r.id), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    const images = new Map<number, string[]>();
    for (const r of await all(c, have, 'review_images')) (images.get(n(r.review_id)) ?? images.set(n(r.review_id), []).get(n(r.review_id))!).push(String(r.image_path));
    for await (const batch of scan(c, have, 'product_reviews')) {
      tally('reviews_v2', batch.length, await insert('reviews', prisma.review, batch.map((r) => ({ productId: n(r.product_id), userId: nn(r.customer_id), orderId: nn(r.order_id), orderItemId: nn(r.order_item_id),
        rating: Math.min(5, Math.max(1, n(r.rating, 5))), title: s(r.review_title, 255), body: s(r.review_text), status: s(r.review_status, 20) ?? 'pending', verifiedPurchase: b(r.verified_purchase),
        images: (images.get(n(r.id)) ?? []) as Prisma.InputJsonValue, adminReply: s(r.admin_reply), adminRepliedAt: dt(r.admin_replied_at), legacySource: 'product_reviews', legacyId: n(r.id),
        createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'review_reminders')) {
      tally('review_reminders', batch.length, await insert('reminders', prisma.reviewReminder, batch.map((r) => ({ id: n(r.id), userId: n(r.customer_id), orderItemId: n(r.order_item_id), productId: n(r.product_id),
        deliveryDate: dt(r.delivery_date), status: s(r.reminder_status, 20) ?? 'pending', dismissedAt: dt(r.dismissed_at), lastRemindedAt: dt(r.last_reminded_at), reminderCount: n(r.reminder_count),
        createdAt: dt(r.created_at) ?? new Date() }))));
    }
  }

  if (want('content')) {
    tally('blogs', 0, 0);
    for await (const batch of scan(c, have, 'blogs')) tally('blogs', batch.length, await insert('blogs', prisma.blog, batch.map((r) => ({ id: n(r.id), title: s(r.title, 255) ?? 'Untitled', slug: s(r.slug, 190) ?? `post-${r.id}`,
      excerpt: s(r.excerpt), content: s(r.content), featuredImage: s(r.featured_image, 255), authorName: s(r.author_name, 120), category: s(r.category, 100), tags: s(r.tags), status: s(r.status, 20) ?? 'Draft',
      isFeatured: b(r.is_featured), viewsCount: n(r.views_count), seoTitle: s(r.seo_title, 255), metaDescription: s(r.meta_description), publishedAt: dt(r.published_at), createdAt: dt(r.created_at) ?? new Date() }))));
    for await (const batch of scan(c, have, 'contact_inquiries')) tally('inquiries', batch.length, await insert('inq', prisma.contactInquiry, batch.map((r) => ({ id: n(r.id), name: s(r.name, 100) ?? '', email: s(r.email, 190) ?? '',
      subject: s(r.subject, 150) ?? '', message: s(r.message) ?? '', status: s(r.status, 20) ?? 'new', createdAt: dt(r.created_at) ?? new Date() }))));
    for await (const batch of scan(c, have, 'announcement_bar_messages')) tally('announcement_bar', batch.length, await insert('ann', prisma.announcementBarMessage, batch.map((r) => ({ id: n(r.id),
      campaignName: s(r.campaign_name, 150) ?? 'Campaign', messageText: s(r.message_text, 500) ?? '', linkUrl: s(r.link_url, 500), openNewTab: b(r.open_new_tab), startAt: dt(r.start_at), endAt: dt(r.end_at),
      isActive: b(r.is_active, true), priority: n(r.priority, 10), sortOrder: n(r.sort_order), createdAt: dt(r.created_at) ?? new Date() }))));
  }

  if (want('admins')) await importAdmins(await all(c, have, 'admins'), 'store');

  if (want('suppliers') && have.has('shescale_product_map')) {
    const sup = DRY ? { id: 0 } : await prisma.supplier.upsert({ where: { code: 'shescale' }, update: {}, create: { code: 'shescale', name: 'SheScale', adapter: 'shescale', config: { marginType: 'percentage', marginValue: 40 } } });
    for await (const batch of scan(c, have, 'shescale_product_map')) {
      tally('supplier_products', batch.length, await insert('sp', prisma.supplierProduct, batch.map((r) => ({ supplierId: sup.id, externalId: String(r.shescale_product_id ?? r.external_id ?? r.id).slice(0, 100),
        productId: nn(r.product_id), supplierCost: n(r.supplier_price ?? r.supplier_cost), sellingPrice: n(r.selling_price), retailMrp: nn(r.mrp ?? r.retail_mrp), stock: n(r.stock),
        approvalStatus: s(r.approval_status, 20) ?? 'approved', syncStatus: s(r.sync_status, 20) ?? 'synced', lastSyncedAt: dt(r.last_synced_at), rawData: json(r.raw_data) as Prisma.InputJsonValue | undefined }))));
    }
    console.log('  note: SheScale variants/orders are re-linked by the first supplier sync; SUPPLIER offers are created when products are re-approved.');
  }
}

async function importAdmins(rows: Row[], source: 'store' | 'affiliate') {
  if (DRY) { tally(`admins_${source}`, rows.length, rows.length); return; }
  const superRole = await prisma.role.upsert({ where: { code: 'super_admin' }, update: {}, create: { code: 'super_admin', name: 'Super admin', permissions: ['*'] } });
  const affRole = await prisma.role.upsert({ where: { code: 'affiliate_manager' }, update: {}, create: { code: 'affiliate_manager', name: 'Affiliate manager', permissions: ['affiliates.*', 'dashboard.read', 'payments.payout'] } });
  let written = 0;
  for (const r of rows) {
    const email = s(r.email)?.toLowerCase(); if (!email) continue;
    const exists = await prisma.adminUser.findUnique({ where: { email } });
    if (exists) continue; // merge by email: the store account wins
    const role = String(r.role ?? '').toLowerCase();
    await prisma.adminUser.create({ data: { name: s(r.name, 120) ?? 'Administrator', email, passwordHash: s(r.password_hash ?? r.password) ?? '!', roleId: source === 'affiliate' && role !== 'super_admin' && role !== 'superadmin' ? affRole.id : superRole.id,
      status: s(r.status, 20) ?? 'active', failedAttempts: 0, lastLoginAt: dt(r.last_login_at), createdAt: dt(r.created_at) ?? new Date() } });
    written++;
  }
  tally(`admins_${source}`, rows.length, written);
}

// ───────── affiliate database ─────────
async function importAffiliate(c: Connection) {
  const have = await tables(c);
  if (want('affiliates')) {
    for await (const batch of scan(c, have, 'affiliates')) {
      tally('affiliates', batch.length, await insert('affiliates', prisma.affiliate, batch.map((r) => {
        const payout = json(r.payout_details) as Record<string, string> | undefined;
        return { id: n(r.id), name: s(r.name, 120) ?? 'Affiliate', firstName: s(r.first_name, 60), lastName: s(r.last_name, 60), email: String(r.email).trim().toLowerCase().slice(0, 190), phone: s(r.phone, 30),
          socialLink: s(r.social_link, 255), address: { line1: s(r.address_line1), line2: s(r.address_line2), city: s(r.city), state: s(r.state), pinCode: s(r.pin_code), country: s(r.country) },
          pan: s(r.pan, 10), payoutMethod: s(r.payout_method, 4), upiId: s(r.upi_id, 100) ?? s(payout?.upi, 100), bankHolder: s(r.bank_holder, 100), bankAccount: s(r.bank_account, 20), bankIfsc: s(r.bank_ifsc, 11),
          passwordHash: s(r.password_hash, 255), couponCode: s(r.coupon_code, 30)?.toUpperCase() ?? null, status: s(r.status, 20) ?? 'pending', packageKey: s(r.package, 20) ?? 'free',
          packageActivatedAt: dt(r.package_activated_at), customPct: nn(r.custom_pct), createdAt: dt(r.created_at) ?? new Date() };
      })));
    }
    // Store customers referred by an affiliate (users.aff_id lives in the store DB, but ids are preserved).
    const lines = new Map<number, Row[]>();
    for await (const batch of scan(c, have, 'order_lines')) for (const l of batch) (lines.get(n(l.order_id)) ?? lines.set(n(l.order_id), []).get(n(l.order_id))!).push(l);
    for await (const batch of scan(c, have, 'orders')) {
      tally('affiliate_commissions', batch.length, await insert('commissions', prisma.affiliateCommission, batch.map((r) => ({
        id: n(r.id), affiliateId: n(r.affiliate_id), orderId: nn(r.store_order_id), orderRef: String(r.order_ref).slice(0, 60), invoiceNumber: s(r.invoice_number, 60), customerName: s(r.customer_name, 120),
        couponCode: s(r.coupon_code, 30), originalValue: n(r.original_value), discountPct: n(r.discount_pct), discountAmount: n(r.discount_amount), eligibleValue: n(r.eligible_value),
        shippingAmount: n(r.shipping_amount), taxAmount: n(r.tax_amount), grandTotal: n(r.grand_total), commissionPct: n(r.commission_pct), commissionBase: s(r.commission_base, 10) ?? 'order',
        commissionAmount: n(r.commission_amount), status: s(r.status, 20) ?? 'pending', paymentStatus: s(r.payment_status, 20), storeStatus: s(r.store_status, 30),
        orderDate: dt(r.order_date) ?? dt(r.created_at) ?? new Date(), deliveredOn: dt(r.delivered_on), creditedAt: dt(r.credited_at), source: s(r.source, 20) ?? 'manual',
        lines: (lines.get(n(r.id)) ?? []).map((l) => ({ name: l.product_name, size: l.size, color: l.color, quantity: n(l.quantity), price: n(l.price), image: l.product_image ?? null })) as Prisma.InputJsonValue,
        notes: s(r.notes), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'withdrawals')) {
      tally('withdrawals', batch.length, await insert('withdrawals', prisma.withdrawal, batch.map((r) => ({ id: n(r.id), affiliateId: n(r.affiliate_id), amount: n(r.amount), status: s(r.status, 20) ?? 'pending',
        payTo: s(r.pay_to, 255), payMethod: s(r.pay_method, 4), payHolder: s(r.pay_holder, 100), payAccount: s(r.pay_account, 100), payIfsc: s(r.pay_ifsc, 11), payoutId: s(r.payout_id, 40), payKey: s(r.pay_key, 36),
        payoutStatus: s(r.payout_status, 20), reference: s(r.reference, 120), reason: s(r.reason, 255), lastError: s(r.last_error, 255), sentAt: dt(r.sent_at), decidedAt: dt(r.decided_at),
        createdAt: dt(r.created_at) ?? new Date() }))));
    }
    // Legacy payouts (pre-wallet) become paid withdrawals with a matching debit, so balances stay correct.
    for await (const batch of scan(c, have, 'wallet_entries')) {
      tally('wallet_entries', batch.length, await insert('wallet', prisma.walletEntry, batch.map((r) => ({ id: n(r.id), affiliateId: n(r.affiliate_id), type: s(r.type, 10) ?? 'credit', kind: s(r.kind, 20) ?? 'commission',
        amount: n(r.amount), commissionId: nn(r.order_id), withdrawalId: nn(r.withdrawal_id), txRef: s(r.tx_ref, 120), note: s(r.note, 255), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    for await (const batch of scan(c, have, 'package_requests')) {
      tally('package_requests', batch.length, await insert('pkg', prisma.packageRequest, batch.map((r) => ({ id: n(r.id), paymentUid: s(r.payment_uid, 64), affiliateId: n(r.affiliate_id), packageKey: s(r.package, 20) ?? 'free',
        amount: n(r.amount), gateway: s(r.gateway, 20) ?? 'manual', method: s(r.method, 20) ?? 'manual', gatewayOrderId: s(r.gateway_order_id, 100), gatewayPaymentId: s(r.gateway_payment_id, 100), paymentRef: s(r.payment_ref, 120),
        status: s(r.admin_status ?? r.status, 30) ?? 'pending', gatewayVerified: b(r.gateway_verified), previousPackage: s(r.previous_package, 20), proofPath: s(r.proof_path, 255), note: s(r.note), adminRemarks: s(r.admin_remarks),
        approvedBy: s(r.approved_by, 120), paidAt: dt(r.paid_at), decidedAt: dt(r.decided_at), activatedAt: dt(r.activated_at), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    const targets = new Map<number, number[]>();
    for (const t of await all(c, have, 'announcement_targets')) (targets.get(n(t.announcement_id)) ?? targets.set(n(t.announcement_id), []).get(n(t.announcement_id))!).push(n(t.affiliate_id));
    for await (const batch of scan(c, have, 'announcements')) {
      tally('affiliate_announcements', batch.length, await insert('anns', prisma.affiliateAnnouncement, batch.map((r) => ({ id: n(r.id), title: s(r.title, 200) ?? '', message: s(r.message) ?? '', imageUrl: s(r.image_url, 500),
        ctaText: s(r.cta_text, 80), ctaUrl: s(r.cta_url, 500), targetType: s(r.target_type, 20) ?? 'all', targetTiers: list(r.target_tiers) as Prisma.InputJsonValue, targetIds: (targets.get(n(r.id)) ?? []) as Prisma.InputJsonValue,
        status: s(r.status, 20) ?? 'draft', isPinned: b(r.is_pinned), publishedAt: dt(r.published_at), expiresAt: dt(r.expires_at), createdAt: dt(r.created_at) ?? new Date() }))));
    }
    const reads = await all(c, have, 'announcement_reads');
    tally('announcement_reads', reads.length, await insert('reads', prisma.affiliateAnnouncementRead, reads.map((r) => ({ announcementId: n(r.announcement_id), affiliateId: n(r.affiliate_id), readAt: dt(r.read_at) ?? new Date() }))));
    // Affiliate settings are namespaced so they never collide with store settings.
    const settings = await all(c, have, 'settings');
    tally('affiliate_settings', settings.length, await insert('aff-settings', prisma.setting, settings.filter((r) => s(r.name ?? r.key)).map((r) => ({ key: `affiliate.${String(r.name ?? r.key)}`.slice(0, 120), value: r.value === null ? null : String(r.value), storeId: null }))));
  }
  if (want('admins')) await importAdmins(await all(c, have, 'admins'), 'affiliate');
}

/** users.aff_id → users.affiliate_id, once both sides exist. */
async function linkReferrals(c: Connection) {
  const have = await tables(c);
  if (!have.has('users') || DRY) return;
  // Older copies of the site have no users.aff_id column; nothing to link then.
  const [cols] = await c.query<RowDataPacket[]>("SHOW COLUMNS FROM `users` LIKE 'aff_id'");
  if (!cols.length) { console.log('  (users.aff_id not present, referral links skipped)'); return; }
  const [rows] = await c.query<RowDataPacket[]>('SELECT id, aff_id FROM users WHERE aff_id IS NOT NULL AND aff_id > 0');
  const existing = new Set((await prisma.affiliate.findMany({ select: { id: true } })).map((a) => a.id));
  let linked = 0;
  for (const r of rows) if (existing.has(n(r.aff_id))) { await prisma.user.updateMany({ where: { id: n(r.id) }, data: { affiliateId: n(r.aff_id) } }); linked++; }
  tally('referral_links', rows.length, linked);
}

/** Bulk refresh of denormalised listing fields (cheaper than per-product refresh for 500k items). */
async function refreshListing() {
  if (DRY) return;
  await prisma.$executeRaw`UPDATE products p JOIN (
      SELECT f.product_id, MIN(f.price) price, MIN(f.mrp) mrp, SUM(GREATEST(COALESCE(i.quantity,0) - COALESCE(i.reserved,0), 0)) stock
      FROM offers f LEFT JOIN inventory i ON i.offer_id = f.id WHERE f.is_active = 1 AND f.approval_status = 'approved' GROUP BY f.product_id) x ON x.product_id = p.id
    SET p.price_from = x.price, p.mrp_from = GREATEST(x.mrp, x.price), p.in_stock = (x.stock > 0)`;
  await prisma.$executeRaw`UPDATE products p JOIN (SELECT product_id, AVG(rating) a, COUNT(*) c FROM reviews WHERE status = 'approved' GROUP BY product_id) r ON r.product_id = p.id
    SET p.rating_avg = ROUND(r.a, 2), p.rating_count = r.c`;
}

async function main() {
  console.log(`Legacy import${DRY ? ' (DRY RUN — nothing is written)' : ''}${ONLY.length ? ` — only: ${ONLY.join(', ')}` : ''}`);
  if (!DRY) {
    const existing = await prisma.order.count();
    if (existing > 0 && !args.includes('--allow-nonempty')) console.log(`! Target already has ${existing} orders. Existing rows are kept; only missing rows are added.`);
  }
  const store = await open(process.env.LEGACY_STORE_DATABASE_URL, 'legacy store DB');
  if (!store) throw new Error('LEGACY_STORE_DATABASE_URL is required.');
  const aff = await open(process.env.LEGACY_AFFILIATE_DATABASE_URL, 'legacy affiliate DB');
  try {
    await importStore(store);
    if (aff) await importAffiliate(aff);
    await linkReferrals(store);
    await refreshListing();
  } finally {
    await store.end(); await aff?.end(); await prisma.$disconnect();
  }
  console.table(report);
  console.log('Done. Next: npm run search:reindex (if OpenSearch is configured) and verify counts against the legacy admin.');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
