import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { OrderStatus, Prisma, SellerType, VendorStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, Auth, CurrentPrincipal, VendorCtx } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { DOCUMENT_TYPES, IMAGE_TYPES, StorageService } from '../../common/infra/storage.service';
import { MailService } from '../../common/infra/mail.service';
import { DomainEvents } from '../../common/events';
import { hashPassword, passwordPolicyError } from '../../common/password';
import { pageParams, slugify, toPage } from '../../common/util';
import { CatalogService } from '../catalog/catalog.service';
import { InventoryService } from '../catalog/inventory.service';
import { ImportService } from '../catalog/import.service';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import { VendorFinanceService } from './vendor-finance.service';
import { D } from '../../common/money';

type Ctx = { vendorId: number; userId: number; role: string };
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

@Controller('vendor')
export class VendorPortalController {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogService, private readonly inventory: InventoryService,
    private readonly imports: ImportService, private readonly storage: StorageService, private readonly finance: VendorFinanceService,
    private readonly lifecycle: OrderLifecycleService, private readonly events: DomainEvents) {}

  /** Public seller registration. Account starts PENDING until an admin verifies KYC. */
  @Post('register') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  async register(@Body() b: { displayName: string; legalName?: string; email: string; phone: string; password: string; name: string; gstin?: string; pan?: string }) {
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!b.displayName?.trim() || !b.name?.trim()) throw new BadRequestException('Store name and your name are required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid email.');
    const pe = passwordPolicyError(b.password);
    if (pe) throw new BadRequestException(pe);
    const gstin = b.gstin?.toUpperCase().trim() || null;
    const pan = b.pan?.toUpperCase().trim() || null;
    if (gstin && !GSTIN.test(gstin)) throw new BadRequestException('Enter a valid GSTIN.');
    if (pan && !PAN.test(pan)) throw new BadRequestException('Enter a valid PAN.');
    if (await this.prisma.vendorUser.findUnique({ where: { email } }) || await this.prisma.vendor.findUnique({ where: { email } })) {
      throw new BadRequestException('A seller account with this email already exists.');
    }
    let slug = slugify(b.displayName); let n = 1;
    while (await this.prisma.vendor.findUnique({ where: { slug } })) slug = `${slugify(b.displayName)}-${++n}`;
    const vendor = await this.prisma.vendor.create({ data: { displayName: b.displayName.trim(), slug, legalName: b.legalName?.trim() || null, email, phone: b.phone?.trim() || null,
      gstin, pan, users: { create: { name: b.name.trim(), email, passwordHash: await hashPassword(b.password), role: 'owner' } } } });
    this.events.emit('vendor.registered', { vendorId: vendor.id });
    return { id: vendor.id, status: vendor.status };
  }

  @Get('me') @Auth('vendor')
  async me(@VendorCtx() c: Ctx) {
    const v = await this.prisma.vendor.findUniqueOrThrow({ where: { id: c.vendorId }, include: { documents: true } });
    return { ...v, bankDetails: v.bankDetails ? { ...(v.bankDetails as object), account: `XXXX${String((v.bankDetails as any).account ?? '').slice(-4)}` } : null };
  }

  @Put('me') @Auth('vendor')
  async update(@VendorCtx() c: Ctx, @Body() b: any) {
    if (c.role !== 'owner') throw new BadRequestException('Only the account owner can change business details.');
    const data: Prisma.VendorUpdateInput = { displayName: b.displayName?.trim(), legalName: b.legalName?.trim(), phone: b.phone?.trim(), address: b.address };
    if (b.gstin !== undefined) { const g = String(b.gstin).toUpperCase().trim(); if (g && !GSTIN.test(g)) throw new BadRequestException('Invalid GSTIN'); data.gstin = g || null; }
    if (b.pan !== undefined) { const p = String(b.pan).toUpperCase().trim(); if (p && !PAN.test(p)) throw new BadRequestException('Invalid PAN'); data.pan = p || null; }
    if (b.bank) {
      if (!b.bank.holder || !/^\d{9,18}$/.test(b.bank.account ?? '') || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(b.bank.ifsc ?? '').toUpperCase())) throw new BadRequestException('Enter valid bank details.');
      data.bankDetails = { holder: b.bank.holder, account: b.bank.account, ifsc: String(b.bank.ifsc).toUpperCase() };
      data.kycStatus = 'submitted'; // bank change requires re-verification before payouts
    }
    await this.prisma.vendor.update({ where: { id: c.vendorId }, data });
    return this.me(c);
  }

  @Post('documents') @Auth('vendor') @UseInterceptors(FileInterceptor('file'))
  async upload(@VendorCtx() c: Ctx, @UploadedFile() file: Express.Multer.File, @Body() b: { docType: string }) {
    if (!file) throw new BadRequestException('Choose a file');
    if (!['gst_certificate', 'pan_card', 'cancelled_cheque', 'address_proof', 'other'].includes(b.docType)) throw new BadRequestException('Unknown document type');
    const key = await this.storage.save(`vendor-kyc/${c.vendorId}`, file, 5 * 1024 * 1024, DOCUMENT_TYPES);
    const doc = await this.prisma.vendorDocument.create({ data: { vendorId: c.vendorId, docType: b.docType, filePath: key } });
    await this.prisma.vendor.update({ where: { id: c.vendorId }, data: { kycStatus: 'submitted' } });
    return doc;
  }

  @Get('dashboard') @Auth('vendor')
  async dashboard(@VendorCtx() c: Ctx) {
    const since = new Date(Date.now() - 30 * 86400_000);
    const [openOrders, products, lowStock, finance, sales30] = await Promise.all([
      this.prisma.orderGroup.count({ where: { vendorId: c.vendorId, status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.PACKED] } } }),
      this.prisma.offer.count({ where: { vendorId: c.vendorId, isActive: true } }),
      this.prisma.inventory.count({ where: { offer: { vendorId: c.vendorId, isActive: true }, quantity: { lte: 5 } } }),
      this.finance.vendorSummary(c.vendorId),
      this.prisma.orderGroup.aggregate({ where: { vendorId: c.vendorId, createdAt: { gte: since }, status: { notIn: [OrderStatus.CANCELLED, OrderStatus.PENDING] } }, _sum: { subtotal: true }, _count: { _all: true } }),
    ]);
    return { openOrders, activeListings: products, lowStock, finance, last30Days: { orders: sales30._count._all, sales: D(sales30._sum.subtotal ?? 0).toNumber() } };
  }

  // Products & listings (strictly scoped to this vendor)
  @Get('products') @Auth('vendor')
  async products(@VendorCtx() c: Ctx, @Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.OfferWhereInput = { vendorId: c.vendorId, ...(q.q ? { product: { name: { contains: q.q } } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.offer.findMany({ where, skip, take, orderBy: { updatedAt: 'desc' },
        include: { product: { select: { id: true, name: true, slug: true, image: true, status: true, createdByVendor: true } }, variant: { select: { sku: true, size: true, color: true } }, inventory: true } }),
      this.prisma.offer.count({ where }),
    ]);
    return toPage(items.map((o) => ({ ...o, product: { ...o.product, image: this.storage.url(o.product.image) }, stock: o.inventory.reduce((s, i) => s + i.quantity, 0) })), total, page, pageSize);
  }

  /** A product this seller created, with only this seller's offers (for the product editor). */
  @Get('products/:id') @Auth('vendor')
  async product(@VendorCtx() c: Ctx, @Param('id', ParseIntPipe) id: number) {
    const p = await this.prisma.product.findFirst({ where: { id, createdByVendor: c.vendorId },
      include: { variants: { include: { offers: { where: { vendorId: c.vendorId }, include: { inventory: true } } } } } });
    if (!p) throw new NotFoundException('Product not found');
    const keys = [p.image, ...((p.images as string[] | null) ?? []), ...p.variants.flatMap((v) => [v.image, ...((v.images as string[] | null) ?? [])])].filter((k): k is string => !!k);
    return { ...p, previews: Object.fromEntries(keys.map((k) => [k, this.storage.url(k)])) };
  }

  @Post('products') @Auth('vendor')
  async createProduct(@VendorCtx() c: Ctx, @Body() b: any) {
    await this.assertApproved(c.vendorId);
    return { id: await this.catalog.upsertProduct({ ...b, id: undefined, isFeatured: false }, { type: 'VENDOR', vendorId: c.vendorId }) };
  }

  @Put('products/:id') @Auth('vendor')
  async updateProduct(@VendorCtx() c: Ctx, @Param('id', ParseIntPipe) id: number, @Body() b: any) {
    await this.assertApproved(c.vendorId); // saving would otherwise re-activate listings of a suspended seller
    return { id: await this.catalog.upsertProduct({ ...b, id }, { type: 'VENDOR', vendorId: c.vendorId }) };
  }

  /** Sell an existing master product (no duplicate product record). */
  @Post('offers') @Auth('vendor')
  async createOffer(@VendorCtx() c: Ctx, @Body() b: { variantId: number; mrp: number; price: number; stock: number; sellerSku?: string; handlingDays?: number }) {
    await this.assertApproved(c.vendorId);
    const variant = await this.prisma.productVariant.findUnique({ where: { id: Number(b.variantId) } });
    if (!variant) throw new NotFoundException('Variant not found');
    if (D(b.price).greaterThan(D(b.mrp))) throw new BadRequestException('Price cannot exceed MRP.');
    const exists = await this.prisma.offer.findFirst({ where: { variantId: variant.id, vendorId: c.vendorId } });
    if (exists) throw new BadRequestException('You already sell this item. Edit your existing listing.');
    const offer = await this.prisma.offer.create({ data: { productId: variant.productId, variantId: variant.id, sellerType: SellerType.VENDOR, vendorId: c.vendorId,
      sellerSku: b.sellerSku, mrp: b.mrp, price: b.price, handlingDays: b.handlingDays ?? 2, priority: 50, approvalStatus: 'pending' } });
    await this.prisma.$transaction((tx) => this.inventory.setQuantity(tx, offer.id, Math.max(0, Math.floor(b.stock ?? 0)), 'vendor_edit'));
    return offer;
  }

  @Put('offers/:id') @Auth('vendor')
  async updateOffer(@VendorCtx() c: Ctx, @Param('id', ParseIntPipe) id: number, @Body() b: { mrp?: number; price?: number; stock?: number; isActive?: boolean; handlingDays?: number }) {
    await this.assertApproved(c.vendorId);
    const offer = await this.prisma.offer.findFirst({ where: { id, vendorId: c.vendorId } });
    if (!offer) throw new NotFoundException();
    const mrp = b.mrp ?? offer.mrp.toNumber(); const price = b.price ?? offer.price.toNumber();
    if (price > mrp) throw new BadRequestException('Price cannot exceed MRP.');
    await this.prisma.offer.update({ where: { id }, data: { mrp, price, isActive: b.isActive, handlingDays: b.handlingDays } });
    if (b.stock !== undefined) await this.prisma.$transaction((tx) => this.inventory.setQuantity(tx, id, Math.max(0, Math.floor(b.stock!)), 'vendor_edit'));
    await this.catalog.refreshProduct(offer.productId);
    return { ok: true };
  }

  @Post('products/import') @Auth('vendor') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async importProducts(@VendorCtx() c: Ctx, @UploadedFile() file: Express.Multer.File) {
    await this.assertApproved(c.vendorId);
    if (!file) throw new BadRequestException('Choose a file.');
    return this.imports.start(file, { type: 'vendor', id: c.vendorId });
  }

  @Get('products/import/:id') @Auth('vendor')
  async importStatus(@VendorCtx() c: Ctx, @Param('id', ParseIntPipe) id: number) {
    const j = await this.prisma.importJob.findFirst({ where: { id, ownerType: 'vendor', ownerId: c.vendorId } });
    if (!j) throw new NotFoundException();
    return j;
  }

  @Post('upload') @Auth('vendor') @UseInterceptors(FileInterceptor('file'))
  async uploadImage(@VendorCtx() c: Ctx, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file');
    const key = await this.storage.save(`vendor-products/${c.vendorId}`, file, undefined, IMAGE_TYPES);
    return { key, url: this.storage.url(key) };
  }

  // Orders (vendor sees only its own OrderGroups and only what it needs to fulfil)
  @Get('orders') @Auth('vendor')
  async orders(@VendorCtx() c: Ctx, @Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.OrderGroupWhereInput = { vendorId: c.vendorId, status: q.status ? (q.status as OrderStatus) : { not: OrderStatus.PENDING } };
    const [items, total] = await Promise.all([
      this.prisma.orderGroup.findMany({ where, skip, take, orderBy: { createdAt: 'desc' },
        include: { items: { select: { id: true, productName: true, sku: true, size: true, color: true, quantity: true, unitPrice: true, lineTotal: true, image: true } },
          order: { select: { orderNumber: true, paymentMethod: true, createdAt: true } } } }),
      this.prisma.orderGroup.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('orders/:groupId') @Auth('vendor')
  async order(@VendorCtx() c: Ctx, @Param('groupId', ParseIntPipe) groupId: number) {
    const g = await this.prisma.orderGroup.findFirst({ where: { id: groupId, vendorId: c.vendorId },
      include: { items: true, order: { select: { orderNumber: true, paymentMethod: true, createdAt: true, shipping: true, shipments: { where: { orderGroupId: groupId } } } } } });
    if (!g) throw new NotFoundException();
    // Share only what is needed to ship: name, phone and delivery address. No email, no payment data.
    const s = g.order.shipping as Record<string, string>;
    return { ...g, order: { ...g.order, shipping: { name: s.name, phone: s.phone, addressLine: s.addressLine, addressLine2: s.addressLine2, landmark: s.landmark, city: s.city, state: s.state, pincode: s.pincode } } };
  }

  @Put('orders/:groupId/status') @Auth('vendor')
  async setGroupStatus(@VendorCtx() c: Ctx, @Param('groupId', ParseIntPipe) groupId: number, @Body() b: { status: 'PROCESSING' | 'PACKED' | 'SHIPPED'; courier?: string; awb?: string; trackingUrl?: string }) {
    const g = await this.prisma.orderGroup.findFirst({ where: { id: groupId, vendorId: c.vendorId } });
    if (!g) throw new NotFoundException();
    const allowed: Record<string, OrderStatus[]> = { PROCESSING: [OrderStatus.CONFIRMED], PACKED: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING], SHIPPED: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.PACKED] };
    if (!allowed[b.status]?.includes(g.status)) throw new BadRequestException(`Cannot move from ${g.status} to ${b.status}.`);
    if (b.status === 'SHIPPED' && !b.awb) throw new BadRequestException('Enter the AWB / tracking number.');
    await this.prisma.orderGroup.update({ where: { id: groupId }, data: { status: b.status } });
    if (b.status === 'SHIPPED') {
      await this.prisma.shipment.create({ data: { orderId: g.orderId, orderGroupId: g.id, providerCode: 'vendor_self', courierName: b.courier ?? null, awbNumber: b.awb,
        trackingUrl: b.trackingUrl ?? null, status: 'SHIPPED', idempotencyKey: `vendor:${g.id}:${b.awb}` } });
    }
    await this.prisma.orderHistory.create({ data: { orderId: g.orderId, status: `vendor_${b.status.toLowerCase()}`, notes: b.awb ? `AWB ${b.awb}` : null, actor: `vendor:${c.vendorId}` } });
    // Roll the customer-facing order forward once every seller has reached the same step.
    const groups = await this.prisma.orderGroup.findMany({ where: { orderId: g.orderId, status: { not: OrderStatus.CANCELLED } } });
    if (groups.every((x) => x.status === b.status)) await this.lifecycle.updateStatus(g.orderId, b.status as OrderStatus, `vendor:${c.vendorId}`).catch(() => undefined);
    return { ok: true };
  }

  @Get('returns') @Auth('vendor')
  returns(@VendorCtx() c: Ctx) { return this.prisma.returnRequest.findMany({ where: { vendorId: c.vendorId }, orderBy: { createdAt: 'desc' }, take: 200 }); }

  @Get('commissions') @Auth('vendor')
  async commissions(@VendorCtx() c: Ctx, @Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.VendorCommissionWhereInput = { vendorId: c.vendorId, ...(q.status ? { status: q.status } : {}) };
    const [items, total, summary] = await Promise.all([
      this.prisma.vendorCommission.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { orderItem: { select: { productName: true, quantity: true, order: { select: { orderNumber: true } } } } } }),
      this.prisma.vendorCommission.count({ where }), this.finance.vendorSummary(c.vendorId),
    ]);
    return { ...toPage(items, total, page, pageSize), summary };
  }

  @Get('settlements') @Auth('vendor')
  settlements(@VendorCtx() c: Ctx) { return this.prisma.settlement.findMany({ where: { vendorId: c.vendorId }, orderBy: { createdAt: 'desc' } }); }

  @Get('analytics') @Auth('vendor')
  async analytics(@VendorCtx() c: Ctx, @Query('days') daysRaw?: string) {
    const days = Math.min(365, Math.max(7, Number(daysRaw) || 30));
    const since = new Date(Date.now() - days * 86400_000);
    const rows = await this.prisma.$queryRaw<Array<{ day: Date; orders: bigint; sales: Prisma.Decimal }>>`
      SELECT DATE(g.created_at) AS day, COUNT(*) AS orders, SUM(g.subtotal) AS sales
      FROM order_groups g WHERE g.vendor_id = ${c.vendorId} AND g.created_at >= ${since} AND g.status NOT IN ('PENDING','CANCELLED')
      GROUP BY DATE(g.created_at) ORDER BY day`;
    const top = await this.prisma.orderItem.groupBy({ by: ['productId', 'productName'], where: { group: { vendorId: c.vendorId, createdAt: { gte: since } }, order: { status: { notIn: ['PENDING', 'CANCELLED'] } } },
      _sum: { quantity: true, lineTotal: true }, orderBy: { _sum: { lineTotal: 'desc' } }, take: 10 });
    return { series: rows.map((r) => ({ day: r.day, orders: Number(r.orders), sales: D(r.sales).toNumber() })), topProducts: top };
  }

  @Get('support') @Auth('vendor')
  tickets(@VendorCtx() c: Ctx) { return this.prisma.supportTicket.findMany({ where: { vendorId: c.vendorId }, orderBy: { updatedAt: 'desc' } }); }

  @Post('support') @Auth('vendor')
  openTicket(@VendorCtx() c: Ctx, @Body() b: { subject: string; message: string }) {
    if (!b.subject?.trim() || !b.message?.trim()) throw new BadRequestException('Subject and message are required.');
    return this.prisma.supportTicket.create({ data: { vendorId: c.vendorId, subject: b.subject.slice(0, 200), messages: [{ from: 'vendor', text: b.message, at: new Date() }] } });
  }

  @Post('support/:id/reply') @Auth('vendor')
  async replyTicket(@VendorCtx() c: Ctx, @Param('id', ParseIntPipe) id: number, @Body() b: { message: string }) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, vendorId: c.vendorId } });
    if (!t) throw new NotFoundException();
    return this.prisma.supportTicket.update({ where: { id }, data: { status: 'open', messages: [...(t.messages as any[]), { from: 'vendor', text: b.message, at: new Date() }] } });
  }

  @Get('notifications') @Auth('vendor')
  notifications(@VendorCtx() c: Ctx) { return this.prisma.notification.findMany({ where: { audience: 'vendor', audienceId: c.vendorId }, orderBy: { createdAt: 'desc' }, take: 50 }); }

  private async assertApproved(vendorId: number) {
    const v = await this.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId } });
    if (v.status === VendorStatus.APPROVED) return;
    throw new BadRequestException(v.status === VendorStatus.PENDING ? 'Your seller account is awaiting approval.'
      : v.status === VendorStatus.SUSPENDED ? 'Your seller account is suspended. Contact support.' : 'Your seller application was not approved.');
  }
}

@Controller('admin/vendors')
export class AdminVendorsController {
  constructor(private readonly prisma: PrismaService, private readonly finance: VendorFinanceService, private readonly audit: AuditService, private readonly mail: MailService, private readonly storage: StorageService) {}

  @Get() @Admin('vendors.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.VendorWhereInput = { ...(q.status ? { status: q.status as VendorStatus } : {}), ...(q.q ? { OR: [{ displayName: { contains: q.q } }, { email: { contains: q.q } }, { gstin: { contains: q.q } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.vendor.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { _count: { select: { offers: true, orderGroups: true } } } }),
      this.prisma.vendor.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('settlements/all') @Admin('vendors.read')
  allSettlements(@Query('status') status?: string) {
    return this.prisma.settlement.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 300, include: { vendor: { select: { displayName: true } } } });
  }

  @Get('tickets/all') @Admin('vendors.read')
  tickets(@Query('status') status?: string) {
    return this.prisma.supportTicket.findMany({ where: { vendorId: { not: null }, ...(status ? { status } : {}) }, orderBy: { updatedAt: 'desc' }, include: { vendor: { select: { displayName: true } } } });
  }

  @Post('tickets/:id/reply') @Admin('vendors.write')
  async replyTicket(@Param('id', ParseIntPipe) id: number, @Body() b: { message: string; close?: boolean }) {
    const t = await this.prisma.supportTicket.findUniqueOrThrow({ where: { id } });
    return this.prisma.supportTicket.update({ where: { id }, data: { status: b.close ? 'closed' : 'answered', messages: [...(t.messages as any[]), { from: 'admin', text: b.message, at: new Date() }] } });
  }

  @Get(':id') @Admin('vendors.read')
  async get(@Param('id', ParseIntPipe) id: number) {
    const v = await this.prisma.vendor.findUnique({ where: { id }, include: { documents: true, users: { omit: { passwordHash: true } }, settlements: { orderBy: { createdAt: 'desc' }, take: 20 } } });
    if (!v) throw new NotFoundException();
    return { ...v, finance: await this.finance.vendorSummary(id) };
  }

  @Put(':id') @Admin('vendors.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: { status?: VendorStatus; kycStatus?: string; commissionPct?: number; settlementCycle?: string }, @CurrentPrincipal() p: Principal) {
    if (b.commissionPct !== undefined && (b.commissionPct < 0 || b.commissionPct > 60)) throw new BadRequestException('Commission must be 0-60%.');
    const before = await this.prisma.vendor.findUniqueOrThrow({ where: { id } });
    const v = await this.prisma.vendor.update({ where: { id }, data: { status: b.status, kycStatus: b.kycStatus, commissionPct: b.commissionPct, settlementCycle: b.settlementCycle } });
    if (b.status && b.status !== before.status) {
      if (b.status !== VendorStatus.APPROVED) await this.prisma.offer.updateMany({ where: { vendorId: id }, data: { isActive: false } });
      await this.mail.send({ to: v.email, subject: `Seller account ${b.status.toLowerCase()}`, html: this.mail.layout('Seller account update', `<p>Your seller account status is now <b>${b.status}</b>.</p>`) });
    }
    await this.audit.record(p, 'vendor.update', 'vendor', id, before, b);
    return v;
  }

  /** Stream a KYC document to an authorised admin (these files are not publicly served). */
  @Get('documents/:docId/file') @Admin('vendors.read')
  async docFile(@Param('docId', ParseIntPipe) docId: number, @Res() res: Response, @CurrentPrincipal() p: Principal) {
    const d = await this.prisma.vendorDocument.findUnique({ where: { id: docId } });
    if (!d) throw new NotFoundException();
    const file = this.storage.pathFor(d.filePath);
    if (!file) throw new NotFoundException();
    await this.audit.record(p, 'vendor.document.view', 'vendor_document', docId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  }

  @Put('documents/:docId') @Admin('vendors.write')
  async reviewDoc(@Param('docId', ParseIntPipe) docId: number, @Body() b: { status: 'approved' | 'rejected'; note?: string }, @CurrentPrincipal() p: Principal) {
    const d = await this.prisma.vendorDocument.update({ where: { id: docId }, data: { status: b.status, reviewNote: b.note } });
    await this.audit.record(p, `vendor.document.${b.status}`, 'vendor_document', docId, undefined, b);
    return d;
  }

  @Post(':id/settlements') @Admin('payments.payout')
  async generate(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const s = await this.finance.generateSettlement(id);
    await this.audit.record(p, 'settlement.generate', 'settlement', s.id);
    return s;
  }

  @Post('settlements/:sid/approve') @Admin('payments.payout')
  async approve(@Param('sid', ParseIntPipe) sid: number, @CurrentPrincipal() p: Principal) {
    const s = await this.finance.approveSettlement(sid);
    await this.audit.record(p, 'settlement.approve', 'settlement', sid);
    return s;
  }

  @Post('settlements/:sid/paid') @Admin('payments.payout')
  async paid(@Param('sid', ParseIntPipe) sid: number, @Body() b: { reference: string }, @CurrentPrincipal() p: Principal) {
    const s = await this.finance.markSettlementPaid(sid, b.reference);
    await this.audit.record(p, 'settlement.paid', 'settlement', sid, undefined, b);
    return s;
  }
}
