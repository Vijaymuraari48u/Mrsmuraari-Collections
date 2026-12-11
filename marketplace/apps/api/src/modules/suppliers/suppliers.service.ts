import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma, ProductStatus, SellerType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { DomainEvents } from '../../common/events';
import { JobsService } from '../../common/infra/jobs.service';
import { SettingsService } from '../../common/settings.service';
import { CatalogService } from '../catalog/catalog.service';
import { InventoryService } from '../catalog/inventory.service';
import { CategoryMapperService } from '../catalog/category-mapper.service';
import { D, round2, toNum } from '../../common/money';
import { slugify } from '../../common/util';
import { SheScaleAdapter, SupplierAdapter, SupplierItem } from './adapters';

/**
 * Supplier (dropship) integration: catalogue browse → import (pending approval)
 * → approve (creates master product + SUPPLIER offers) → scheduled stock/price
 * sync → order forwarding on order.confirmed with an idempotency key.
 */
@Injectable()
export class SuppliersService implements OnModuleInit {
  private readonly log = new Logger('Suppliers');

  constructor(
    private readonly mapper: CategoryMapperService,
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
    private readonly jobs: JobsService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
  ) {}

  onModuleInit() {
    this.jobs.register('supplier.sync', (d) => this.sync((d as { supplierId: number }).supplierId, 'scheduled'));
    this.jobs.register('supplier.sync-all', () => this.syncAll());
    this.jobs.register('supplier.forward-order', (d) => this.forwardOrder((d as { orderId: number }).orderId));
    this.jobs.register('supplier.track-all', () => this.trackAll());
    this.jobs.repeat('supplier.sync-all', 6 * 3600_000).catch(() => undefined);
    this.jobs.repeat('supplier.track-all', 3 * 3600_000).catch(() => undefined);
    this.events.on('order.confirmed', ({ orderId }) => this.jobs.enqueue('supplier.forward-order', { orderId }, { jobId: `sup-fwd-${orderId}`, attempts: 5 }));
  }

  async adapterFor(supplierId: number): Promise<SupplierAdapter> {
    const s = await this.prisma.supplier.findUnique({ where: { id: supplierId } });
    if (!s) throw new NotFoundException('Supplier not found');
    if (s.adapter === 'shescale') return new SheScaleAdapter(this.prisma, s.id);
    throw new BadRequestException(`Supplier adapter "${s.adapter}" has no API integration (use CSV import).`);
  }

  /** Default SheScale supplier row so the integration works out of the box. */
  async ensureDefaults() {
    return this.prisma.supplier.upsert({ where: { code: 'shescale' }, update: {}, create: { code: 'shescale', name: 'SheScale', adapter: 'shescale', config: { marginType: 'percentage', marginValue: 40 } } });
  }

  // ───────── pricing rule (legacy: supplier cost + margin, never below cost, rounded) ─────────
  private async priceFor(supplierId: number, cost: number, mrp: number | null, override?: { marginType?: string; marginValue?: number }) {
    const s = await this.prisma.supplier.findUnique({ where: { id: supplierId } });
    const cfg = (s?.config ?? {}) as { marginType?: string; marginValue?: number; roundTo?: number };
    const type = override?.marginType ?? cfg.marginType ?? 'percentage';
    const value = override?.marginValue ?? cfg.marginValue ?? (await this.settings.num('supplier.default_margin_pct', 40));
    let price = type === 'fixed' ? D(cost).add(value) : D(cost).mul(D(100).add(value)).div(100);
    const roundTo = cfg.roundTo ?? 1;
    if (roundTo > 1) price = D(Math.ceil(price.toNumber() / roundTo) * roundTo);
    price = round2(price);
    let mrpD = mrp && mrp > 0 ? D(mrp) : price;
    if (mrpD.lessThan(price)) mrpD = price;
    return { price, mrp: mrpD, marginType: type, marginValue: value };
  }

  // ───────── browse / import ─────────
  async browse(supplierId: number, page = 1, limit = 24, search?: string) {
    const adapter = await this.adapterFor(supplierId);
    const res = await adapter.listProducts(page, limit, search);
    const mapped = await this.prisma.supplierProduct.findMany({ where: { supplierId, externalId: { in: res.items.map((i) => i.externalId) } }, select: { externalId: true, approvalStatus: true, productId: true } });
    const byId = new Map(mapped.map((m) => [m.externalId, m]));
    return { ...res, items: res.items.map(({ raw: _r, ...i }) => ({ ...i, imported: byId.get(i.externalId) ?? null })) };
  }

  /** Save supplier items locally as pending; nothing is visible to customers until approved. */
  async importItems(supplierId: number, externalIds: string[], opts: { marginType?: string; marginValue?: number; autoApprove?: boolean } = {}) {
    const adapter = await this.adapterFor(supplierId);
    const out = { imported: 0, failed: [] as Array<{ id: string; error: string }> };
    for (const id of externalIds.slice(0, 200)) {
      try {
        const item = await adapter.getProduct(id);
        if (!item) throw new Error('Not found at supplier');
        const sp = await this.saveItem(supplierId, item, opts);
        if (opts.autoApprove) await this.approve(sp.id);
        out.imported++;
      } catch (e) { out.failed.push({ id, error: (e as Error).message }); }
    }
    return out;
  }

  private async saveItem(supplierId: number, item: SupplierItem, opts: { marginType?: string; marginValue?: number }) {
    const pr = await this.priceFor(supplierId, item.cost, item.mrp, opts);
    const sp = await this.prisma.supplierProduct.upsert({
      where: { supplierId_externalId: { supplierId, externalId: item.externalId } },
      create: { supplierId, externalId: item.externalId, externalCategoryId: item.categoryId, externalCategoryName: item.categoryName, supplierCost: item.cost,
        retailMrp: pr.mrp, sellingPrice: pr.price, marginType: pr.marginType, marginValue: pr.marginValue, stock: item.stock,
        stockStatus: item.stock > 0 ? 'in_stock' : 'out_of_stock', rawData: item.raw as Prisma.InputJsonValue, lastSyncedAt: new Date() },
      update: { supplierCost: item.cost, stock: item.stock, stockStatus: item.stock > 0 ? 'in_stock' : 'out_of_stock', rawData: item.raw as Prisma.InputJsonValue, lastSyncedAt: new Date() },
    });
    const variants = item.variants.length ? item.variants : [{ externalId: 'default', sku: null, size: null, color: null, cost: item.cost, stock: item.stock, image: null }];
    for (const v of variants) {
      const vp = await this.priceFor(supplierId, v.cost || item.cost, item.mrp, opts);
      await this.prisma.supplierVariant.upsert({
        where: { supplierProductId_externalVariantId: { supplierProductId: sp.id, externalVariantId: v.externalId } },
        create: { supplierProductId: sp.id, externalVariantId: v.externalId, externalSku: v.sku, size: v.size, color: v.color, supplierCost: v.cost || item.cost, sellingPrice: vp.price, stock: v.stock, stockStatus: v.stock > 0 ? 'in_stock' : 'out_of_stock', lastSyncedAt: new Date() },
        update: { supplierCost: v.cost || item.cost, stock: v.stock, stockStatus: v.stock > 0 ? 'in_stock' : 'out_of_stock', lastSyncedAt: new Date() },
      });
    }
    return sp;
  }

  /** Approve: create/attach master product, variants and SUPPLIER offers with stock. */
  async approve(supplierProductId: number, input: { categoryId?: number | null; name?: string; sellingPrice?: number } = {}) {
    const sp = await this.prisma.supplierProduct.findUnique({ where: { id: supplierProductId }, include: { variants: true, supplier: true } });
    if (!sp) throw new NotFoundException();
    const raw = (sp.rawData ?? {}) as Record<string, any>;
    const item = new SheScaleAdapter(this.prisma, sp.supplierId).normalise(raw);
    if (input.sellingPrice !== undefined) {
      if (D(input.sellingPrice).lessThan(sp.supplierCost)) throw new BadRequestException('Selling price cannot be below supplier cost.');
      await this.prisma.supplierProduct.update({ where: { id: sp.id }, data: { sellingPrice: input.sellingPrice } });
      await this.prisma.supplierVariant.updateMany({ where: { supplierProductId: sp.id }, data: { sellingPrice: input.sellingPrice } });
    }

    // Auto-map supplier category to existing MrsMuraari category (never create/replace our categories)
    let resolvedCategoryId: number | null = input.categoryId ?? null;
    if (!resolvedCategoryId && sp.externalCategoryName) {
      // Same matching as file imports: saved mappings, then our own category names. Never creates categories.
      resolvedCategoryId = (await this.mapper.matcher(sp.supplier.code)).match(sp.externalCategoryName).categoryId;
    }

    // Check ProductExternalRef to prevent duplicate master products across re-imports
    const extRef = await this.prisma.productExternalRef.findUnique({
      where: { source_externalId: { source: slugify(sp.supplier.code), externalId: sp.externalId } },
      select: { productId: true },
    });

    const productId = sp.productId ?? extRef?.productId ?? (await this.catalog.upsertProduct({
      name: input.name || item.name, categoryId: resolvedCategoryId, description: item.description, image: item.images[0] ?? null, images: item.images,
      status: ProductStatus.ACTIVE, variants: sp.variants.map((v) => ({ sku: this.variantSku(sp.supplierId, sp.externalId, v.externalVariantId), size: v.size, color: v.color })),
    }, { type: 'FIRST_PARTY' }));

    await this.prisma.productExternalRef.upsert({
      where: { source_externalId: { source: slugify(sp.supplier.code), externalId: sp.externalId } },
      create: { source: slugify(sp.supplier.code), externalId: sp.externalId, productId },
      update: { productId },
    });

    const variants = await this.prisma.supplierVariant.findMany({ where: { supplierProductId: sp.id } });
    await this.prisma.$transaction(async (tx) => {
      for (const v of variants) {
        const sku = this.variantSku(sp.supplierId, sp.externalId, v.externalVariantId);
        let pv = await tx.productVariant.findUnique({ where: { sku } });
        if (!pv) pv = await tx.productVariant.create({ data: { productId, sku, size: v.size, color: v.color } });
        const existing = await tx.offer.findFirst({ where: { variantId: pv.id, sellerType: SellerType.SUPPLIER, supplierId: sp.supplierId, vendorId: null } });
        const data = { mrp: D(sp.retailMrp ?? v.sellingPrice).lessThan(v.sellingPrice) ? v.sellingPrice : (sp.retailMrp ?? v.sellingPrice), price: v.sellingPrice, costPrice: v.supplierCost, isActive: true, approvalStatus: 'approved' };
        const offer = existing ? await tx.offer.update({ where: { id: existing.id }, data })
          : await tx.offer.create({ data: { ...data, productId, variantId: pv.id, sellerType: SellerType.SUPPLIER, supplierId: sp.supplierId, sellerSku: v.externalSku, priority: 30, handlingDays: 3 } });
        await this.inventory.setQuantity(tx, offer.id, v.stock, 'supplier_sync');
        await tx.supplierVariant.update({ where: { id: v.id }, data: { variantId: pv.id } });
      }
      await tx.supplierProduct.update({ where: { id: sp.id }, data: { productId, approvalStatus: 'approved', syncStatus: 'synced', syncError: null } });
    });
    await this.catalog.refreshProduct(productId);
    return { productId };
  }

  async reject(supplierProductId: number) {
    const sp = await this.prisma.supplierProduct.update({ where: { id: supplierProductId }, data: { approvalStatus: 'rejected' } });
    if (sp.productId) {
      await this.prisma.offer.updateMany({ where: { productId: sp.productId, supplierId: sp.supplierId }, data: { isActive: false } });
      await this.catalog.refreshProduct(sp.productId);
    }
    return { ok: true };
  }

  private variantSku(supplierId: number, ext: string, extVar: string) {
    return `SUP${supplierId}-${slugify(ext).slice(0, 40)}${extVar === 'default' ? '' : `-${slugify(extVar).slice(0, 30)}`}`.toUpperCase();
  }

  // ───────── sync ─────────
  async syncAll() {
    const suppliers = await this.prisma.supplier.findMany({ where: { isActive: true, adapter: { not: 'csv' } } });
    for (const s of suppliers) await this.sync(s.id, 'scheduled').catch((e) => this.log.warn(`sync ${s.code}: ${(e as Error).message}`));
  }

  /** Stock + cost refresh. Offers go inactive when stock hits 0 or cost rises above selling price. */
  async sync(supplierId: number, trigger: 'manual' | 'scheduled' = 'manual') {
    const adapter = await this.adapterFor(supplierId);
    if (!adapter.configured()) return { skipped: 'not configured' };
    const run = await this.prisma.supplierSyncRun.create({ data: { supplierId, trigger, action: 'stock_price' } });
    const stats = { productsChecked: 0, variantsChecked: 0, stockChanges: 0, priceChanges: 0, errorsCount: 0 };
    const rows = await this.prisma.supplierProduct.findMany({ where: { supplierId, approvalStatus: 'approved' }, include: { variants: true } });
    for (const sp of rows) {
      stats.productsChecked++;
      try {
        const item = await adapter.getProduct(sp.externalId);
        if (!item) { await this.prisma.supplierProduct.update({ where: { id: sp.id }, data: { syncStatus: 'error', syncError: 'Missing at supplier', stock: 0 } }); await this.setStock(sp.id, null, 0); stats.errorsCount++; continue; }
        const costChanged = !D(item.cost).equals(sp.supplierCost);
        if (costChanged) stats.priceChanges++;
        await this.prisma.supplierProduct.update({ where: { id: sp.id }, data: {
          supplierCost: item.cost, previousSupplierCost: costChanged ? sp.supplierCost : undefined, lastPriceChangeAt: costChanged ? new Date() : undefined,
          stock: item.stock, stockStatus: item.stock > 0 ? 'in_stock' : 'out_of_stock', rawData: item.raw as Prisma.InputJsonValue, syncStatus: 'synced', syncError: null, lastSyncedAt: new Date() } });
        const variants = item.variants.length ? item.variants : [{ externalId: 'default', cost: item.cost, stock: item.stock }];
        for (const v of variants) {
          stats.variantsChecked++;
          const local = sp.variants.find((x) => x.externalVariantId === v.externalId);
          if (!local) continue;
          if (local.stock !== v.stock) stats.stockChanges++;
          const cost = v.cost || item.cost;
          await this.prisma.supplierVariant.update({ where: { id: local.id }, data: { stock: v.stock, supplierCost: cost, stockStatus: v.stock > 0 ? 'in_stock' : 'out_of_stock', lastSyncedAt: new Date() } });
          // Never sell below cost: disable the offer until an admin re-prices it.
          const belowCost = D(cost).greaterThan(local.sellingPrice);
          await this.setStock(sp.id, local.variantId, v.stock, belowCost);
        }
        if (sp.productId) await this.catalog.refreshProduct(sp.productId);
      } catch (e) {
        stats.errorsCount++;
        await this.prisma.supplierProduct.update({ where: { id: sp.id }, data: { syncStatus: 'error', syncError: (e as Error).message.slice(0, 500) } });
      }
    }
    await this.prisma.supplierSyncRun.update({ where: { id: run.id }, data: { ...stats, completedAt: new Date() } });
    this.events.emit('supplier.update', { supplierId, message: `Sync finished: ${stats.stockChanges} stock and ${stats.priceChanges} price changes, ${stats.errorsCount} errors.` });
    return stats;
  }

  private async setStock(supplierProductId: number, variantId: number | null, qty: number, deactivate = false) {
    const sp = await this.prisma.supplierProduct.findUniqueOrThrow({ where: { id: supplierProductId } });
    if (!sp.productId) return;
    const offers = await this.prisma.offer.findMany({ where: { productId: sp.productId, supplierId: sp.supplierId, ...(variantId ? { variantId } : {}) } });
    for (const o of offers) {
      await this.prisma.$transaction(async (tx) => {
        await this.inventory.setQuantity(tx, o.id, qty, 'supplier_sync');
        if (deactivate && o.isActive) await tx.offer.update({ where: { id: o.id }, data: { isActive: false } });
      });
    }
  }

  // ───────── order forwarding ─────────
  async forwardOrder(orderId: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { groups: { where: { sellerType: SellerType.SUPPLIER }, include: { items: { include: { offer: true } } } }, user: true } });
    if (!order || !order.groups.length) return { skipped: true };
    const autoForward = await this.settings.bool('supplier.auto_forward_orders', true);
    const results: unknown[] = [];
    for (const g of order.groups) {
      if (!g.supplierId) continue;
      const key = `order-${order.id}-group-${g.id}`;
      const existing = await this.prisma.supplierOrder.findUnique({ where: { idempotencyKey: key } });
      if (existing && ['submitted', 'shipped', 'delivered'].includes(existing.status)) { results.push({ groupId: g.id, status: existing.status }); continue; }
      const lines = await Promise.all(g.items.map(async (it) => {
        const sv = it.variantId ? await this.prisma.supplierVariant.findFirst({ where: { variantId: it.variantId }, include: { supplierProduct: true } }) : null;
        return { it, sv };
      }));
      const supplierTotal = lines.reduce((s, { it, sv }) => s.add(D(sv?.supplierCost ?? it.offer?.costPrice ?? 0).mul(it.quantity)), D(0));
      const so = existing ?? await this.prisma.supplierOrder.create({ data: { supplierId: g.supplierId, orderId: order.id, orderGroupId: g.id, idempotencyKey: key,
        supplierTotal: round2(supplierTotal), paymentType: order.paymentMethod === 'cod' ? 'cod' : 'prepaid', status: 'ready' } });
      if (!autoForward) { results.push({ groupId: g.id, status: 'ready' }); continue; }
      const sh = (order.shipping ?? {}) as Record<string, string>;
      try {
        const adapter = await this.adapterFor(g.supplierId);
        const res = await adapter.createOrder({
          idempotencyKey: key, orderNumber: order.orderNumber, paymentType: so.paymentType as 'cod' | 'prepaid',
          codAmount: so.paymentType === 'cod' ? toNum(g.subtotal) : 0,
          customer: { name: sh.name ?? '', phone: sh.phone ?? '', email: order.user?.email ?? order.guestEmail ?? '', address: [sh.addressLine, sh.addressLine2, sh.landmark].filter(Boolean).join(', '),
            city: sh.city ?? '', state: sh.state ?? '', pincode: sh.pincode ?? '', country: sh.country ?? 'India' },
          lines: lines.map(({ it, sv }) => ({ externalProductId: sv?.supplierProduct.externalId ?? '', externalVariantId: sv && sv.externalVariantId !== 'default' ? sv.externalVariantId : null,
            quantity: it.quantity, size: it.size, color: it.color, unitCost: toNum(sv?.supplierCost ?? 0), customerPrice: toNum(it.unitPrice), name: it.productName })),
        });
        await this.prisma.supplierOrder.update({ where: { id: so.id }, data: { status: 'submitted', externalOrderId: res.externalOrderId, submittedAt: new Date(), errorMessage: null, rawResponse: res.raw as Prisma.InputJsonValue } });
        results.push({ groupId: g.id, status: 'submitted' });
      } catch (e) {
        await this.prisma.supplierOrder.update({ where: { id: so.id }, data: { status: 'failed', errorMessage: (e as Error).message.slice(0, 1000) } });
        this.events.emit('supplier.update', { supplierId: g.supplierId, message: `Order ${order.orderNumber} could not be forwarded: ${(e as Error).message}` });
        throw e; // let the job retry
      }
    }
    return results;
  }

  async trackAll() {
    const open = await this.prisma.supplierOrder.findMany({ where: { status: { in: ['submitted', 'shipped'] }, externalOrderId: { not: null } }, take: 200 });
    for (const so of open) await this.track(so.id).catch(() => undefined);
  }

  async track(supplierOrderId: number) {
    const so = await this.prisma.supplierOrder.findUniqueOrThrow({ where: { id: supplierOrderId } });
    if (!so.externalOrderId) return so;
    const adapter = await this.adapterFor(so.supplierId);
    const t = await adapter.tracking(so.externalOrderId);
    return this.applyTracking(so.id, t);
  }

  async applyTracking(id: number, t: { status: string | null; courier: string | null; awb: string | null; trackingUrl: string | null }) {
    const s = (t.status ?? '').toLowerCase();
    const status = /deliver/.test(s) ? 'delivered' : /ship|transit|dispatch|out for/.test(s) ? 'shipped' : /cancel/.test(s) ? 'cancelled' : undefined;
    const so = await this.prisma.supplierOrder.update({ where: { id }, data: { trackingStatus: t.status, courierName: t.courier ?? undefined, awbNumber: t.awb ?? undefined,
      trackingUrl: t.trackingUrl ?? undefined, status, shippedAt: status === 'shipped' ? new Date() : undefined, deliveredAt: status === 'delivered' ? new Date() : undefined } });
    if (status) this.events.emit('shipment.update', { orderId: so.orderId, status, awb: so.awbNumber });
    return so;
  }

  async handleWebhook(body: Record<string, any>) {
    const ext = String(body?.order_id ?? body?.data?.order_id ?? '');
    const ref = String(body?.reference_id ?? body?.data?.reference_id ?? '');
    const so = await this.prisma.supplierOrder.findFirst({ where: { OR: [ext ? { externalOrderId: ext } : { id: -1 }, ref ? { order: { orderNumber: ref } } : { id: -1 }] } });
    if (so) {
      const d = body?.data ?? body;
      await this.applyTracking(so.id, { status: d.status ?? d.tracking_status ?? null, courier: d.courier_name ?? null, awb: d.awb_number ?? d.awb ?? null, trackingUrl: d.tracking_url ?? null });
    }
    const pid = String(body?.product_id ?? body?.data?.product_id ?? '');
    if (pid && /stock|price|product/.test(String(body?.event ?? ''))) {
      const sp = await this.prisma.supplierProduct.findFirst({ where: { externalId: pid } });
      if (sp) await this.jobs.enqueue('supplier.sync', { supplierId: sp.supplierId });
    }
    return { ok: true };
  }
}
