import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { hmacSha256, safeEqual } from '../../common/crypto';
import { env } from '../../config/env';
import { pageParams, toPage } from '../../common/util';
import { SuppliersService } from './suppliers.service';

@Controller('admin/suppliers')
export class AdminSuppliersController {
  constructor(private readonly prisma: PrismaService, private readonly suppliers: SuppliersService, private readonly audit: AuditService) {}

  @Get() @Admin('suppliers.read')
  async list() {
    await this.suppliers.ensureDefaults();
    const rows = await this.prisma.supplier.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { products: true, orders: true } } } });
    return rows.map((r) => ({ ...r, configured: r.adapter === 'shescale' ? !!(env.shescale.baseUrl && env.shescale.apiKey) : true }));
  }

  @Post() @Admin('suppliers.write')
  async create(@Body() b: { code: string; name: string; adapter?: string; config?: Record<string, unknown> }, @CurrentPrincipal() p: Principal) {
    if (!b.code || !b.name) throw new BadRequestException('Code and name are required.');
    const s = await this.prisma.supplier.create({ data: { code: b.code.toLowerCase(), name: b.name, adapter: b.adapter ?? 'csv', config: (b.config ?? {}) as Prisma.InputJsonValue } });
    await this.audit.record(p, 'supplier.create', 'supplier', s.id);
    return s;
  }

  @Put(':id') @Admin('suppliers.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; isActive?: boolean; config?: Record<string, unknown> }, @CurrentPrincipal() p: Principal) {
    const s = await this.prisma.supplier.update({ where: { id }, data: { name: b.name, isActive: b.isActive, config: b.config as Prisma.InputJsonValue | undefined } });
    await this.audit.record(p, 'supplier.update', 'supplier', id, undefined, b);
    return s;
  }

  @Post(':id/test') @Admin('suppliers.read')
  async test(@Param('id', ParseIntPipe) id: number) { return (await this.suppliers.adapterFor(id)).test(); }

  @Get(':id/catalog') @Admin('suppliers.read')
  browse(@Param('id', ParseIntPipe) id: number, @Query('page') page?: string, @Query('limit') limit?: string, @Query('search') search?: string) {
    return this.suppliers.browse(id, Math.max(1, Number(page) || 1), Math.min(100, Number(limit) || 24), search);
  }

  @Post(':id/import') @Admin('suppliers.write')
  async import(@Param('id', ParseIntPipe) id: number, @Body() b: { externalIds: string[]; marginType?: string; marginValue?: number; autoApprove?: boolean }, @CurrentPrincipal() p: Principal) {
    if (!Array.isArray(b.externalIds) || !b.externalIds.length) throw new BadRequestException('Select at least one product.');
    const r = await this.suppliers.importItems(id, b.externalIds.map(String), b);
    await this.audit.record(p, 'supplier.import', 'supplier', id, undefined, { count: r.imported });
    return r;
  }

  @Get(':id/products') @Admin('suppliers.read')
  async products(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.SupplierProductWhereInput = { supplierId: id, ...(q.approval ? { approvalStatus: q.approval } : {}), ...(q.sync ? { syncStatus: q.sync } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.supplierProduct.findMany({ where, skip, take: pageSize, orderBy: { updatedAt: 'desc' }, omit: { rawData: true },
        include: { product: { select: { id: true, name: true, slug: true } }, variants: true } }),
      this.prisma.supplierProduct.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Post('products/:spId/approve') @Admin('suppliers.write')
  async approve(@Param('spId', ParseIntPipe) spId: number, @Body() b: { categoryId?: number; name?: string; sellingPrice?: number }, @CurrentPrincipal() p: Principal) {
    const r = await this.suppliers.approve(spId, b);
    await this.audit.record(p, 'supplier.product.approve', 'supplier_product', spId, undefined, b);
    return r;
  }

  @Post('products/:spId/reject') @Admin('suppliers.write')
  async reject(@Param('spId', ParseIntPipe) spId: number, @CurrentPrincipal() p: Principal) {
    await this.audit.record(p, 'supplier.product.reject', 'supplier_product', spId);
    return this.suppliers.reject(spId);
  }

  @Post(':id/sync') @Admin('suppliers.write')
  sync(@Param('id', ParseIntPipe) id: number) { return this.suppliers.sync(id, 'manual'); }

  @Get(':id/sync-runs') @Admin('suppliers.read')
  runs(@Param('id', ParseIntPipe) id: number) { return this.prisma.supplierSyncRun.findMany({ where: { supplierId: id }, orderBy: { startedAt: 'desc' }, take: 50 }); }

  @Get(':id/logs') @Admin('suppliers.read')
  async logs(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const [items, total] = await Promise.all([
      this.prisma.supplierApiLog.findMany({ where: { supplierId: id }, orderBy: { createdAt: 'desc' }, skip, take: pageSize }),
      this.prisma.supplierApiLog.count({ where: { supplierId: id } }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('orders/all') @Admin('suppliers.read')
  async orders(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.SupplierOrderWhereInput = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([
      this.prisma.supplierOrder.findMany({ where, skip, take: pageSize, orderBy: { createdAt: 'desc' }, omit: { rawResponse: true },
        include: { supplier: { select: { name: true } }, order: { select: { orderNumber: true, totalAmount: true, status: true } } } }),
      this.prisma.supplierOrder.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Post('orders/:orderId/forward') @Admin('suppliers.write')
  async forward(@Param('orderId', ParseIntPipe) orderId: number, @CurrentPrincipal() p: Principal) {
    await this.audit.record(p, 'supplier.order.forward', 'order', orderId);
    return this.suppliers.forwardOrder(orderId);
  }

  @Post('orders/track/:soId') @Admin('suppliers.read')
  track(@Param('soId', ParseIntPipe) soId: number) { return this.suppliers.track(soId); }
}

@Controller('webhooks')
export class SupplierWebhookController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Post('shescale') @HttpCode(200)
  shescale(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-shescale-signature') sig: string) {
    const secret = env.shescale.webhookSecret;
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
    if (!secret || !sig || !safeEqual(sig.replace(/^sha256=/, ''), hmacSha256(secret, raw))) throw new UnauthorizedException('Invalid signature');
    return this.suppliers.handleWebhook(req.body as Record<string, unknown> as Record<string, any>);
  }
}
