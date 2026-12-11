import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Post, Put, Query, UnauthorizedException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { parse } from 'csv-parse/sync';
import { createHash } from 'crypto';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { safeEqual } from '../../common/crypto';
import { env } from '../../config/env';
import { pageParams, toPage } from '../../common/util';
import { ShippingService } from './shipping.service';

@Controller('shipping')
export class PublicShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('pincode/:pin')
  pincode(@Param('pin') pin: string) { return this.shipping.pincodeLookup(String(pin).replace(/\D/g, '')); }

  @Get('serviceability')
  serviceability(@Query('pincode') pin: string, @Query('paymentMethod') pm?: string, @Query('value') value?: string) {
    return this.shipping.serviceability(String(pin ?? '').replace(/\D/g, ''), pm === 'cod', Number(value) || 1000);
  }
}

@Controller('webhooks')
export class ShippingWebhookController {
  constructor(private readonly shipping: ShippingService) {}

  private check(token: string | undefined) {
    if (!env.shippingWebhookToken || !token || !safeEqual(token, env.shippingWebhookToken)) throw new UnauthorizedException();
  }

  @Post('shiprocket') @HttpCode(200)
  shiprocket(@Headers('x-api-key') key: string, @Query('token') qt: string, @Body() body: unknown) { this.check(key ?? qt); return this.shipping.handleWebhook('shiprocket', body); }

  @Post('ithink') @HttpCode(200)
  ithink(@Headers('x-api-key') key: string, @Query('token') qt: string, @Body() body: unknown) { this.check(key ?? qt); return this.shipping.handleWebhook('ithink', body); }
}

@Controller('admin/shipping')
export class AdminShippingController {
  constructor(private readonly prisma: PrismaService, private readonly shipping: ShippingService, private readonly audit: AuditService) {}

  @Get('providers') @Admin('shipping.read')
  providers() { return this.shipping.providers(); }

  @Put('providers/:code') @Admin('shipping.write')
  async saveProvider(@Param('code') code: string, @Body() b: { isActive?: boolean; isDefault?: boolean; priority?: number; settings?: Record<string, unknown> }, @CurrentPrincipal() p: Principal) {
    if (b.isDefault) await this.prisma.shippingProvider.updateMany({ data: { isDefault: false } });
    const r = await this.prisma.shippingProvider.upsert({ where: { code }, create: { code, name: code, isActive: b.isActive ?? true, isDefault: !!b.isDefault, priority: b.priority ?? 10, settings: b.settings as any },
      update: { isActive: b.isActive, isDefault: b.isDefault, priority: b.priority, settings: b.settings as any } });
    await this.audit.record(p, 'shipping.provider', 'shipping_provider', code, undefined, b);
    return r;
  }

  @Get('ready-to-ship') @Admin('shipping.read')
  readyToShip() {
    return this.prisma.order.findMany({ where: { status: { in: ['CONFIRMED', 'PROCESSING', 'PACKED'] }, shipments: { none: { isCancelled: false } }, groups: { some: { sellerType: 'FIRST_PARTY' } } },
      orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, orderNumber: true, createdAt: true, totalAmount: true, paymentMethod: true, shippingPincode: true, shipping: true, status: true } });
  }

  @Get('shipments') @Admin('shipping.read')
  async shipments(@Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where = { ...(q.status ? { status: q.status } : {}), ...(q.provider ? { providerCode: q.provider } : {}), ...(q.awb ? { awbNumber: { contains: q.awb } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.shipment.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { order: { select: { orderNumber: true } } } }),
      this.prisma.shipment.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('ndr') @Admin('shipping.read')
  ndr() { return this.prisma.shipment.findMany({ where: { status: { in: ['NDR', 'RTO'] }, isCancelled: false }, include: { order: { select: { orderNumber: true, shipping: true } }, events: { take: 3, orderBy: { eventTime: 'desc' } } } }); }

  @Get('logs') @Admin('shipping.read')
  logs(@Query('provider') provider?: string) { return this.prisma.shippingApiLog.findMany({ where: provider ? { providerCode: provider } : {}, orderBy: { createdAt: 'desc' }, take: 200 }); }

  @Post('orders/:id/rates') @Admin('shipping.write')
  rates(@Param('id', ParseIntPipe) id: number) { return this.shipping.compareRates(id); }

  @Post('orders/:id/book') @Admin('shipping.write')
  async book(@Param('id', ParseIntPipe) id: number, @Body() b: { provider: string; courierId?: string; orderGroupId?: number }, @CurrentPrincipal() p: Principal) {
    const s = await this.shipping.book(id, b.provider, b.courierId, p.sub, b.orderGroupId);
    await this.audit.record(p, 'shipment.book', 'shipment', s.id, undefined, b);
    return s;
  }

  @Post('shipments/:id/manifest') @Admin('shipping.write')
  manifest(@Param('id', ParseIntPipe) id: number) { return this.shipping.manifest(id); }

  @Post('shipments/:id/reattempt') @Admin('shipping.write')
  async reattempt(@Param('id', ParseIntPipe) id: number, @Body() b: { remarks?: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.shipping.ndrReattempt(id, String(b.remarks ?? '').slice(0, 200));
    await this.audit.record(p, 'shipment.ndr_reattempt', 'shipment', id, undefined, b);
    return r;
  }

  @Post('returns/:returnId/pickup') @Admin('shipping.write')
  async returnPickup(@Param('returnId', ParseIntPipe) returnId: number, @CurrentPrincipal() p: Principal) {
    const r = await this.shipping.bookReturnPickup(returnId, p.sub);
    await this.audit.record(p, 'return.pickup_book', 'return', returnId);
    return r;
  }

  @Post('returns/:returnId/pickup/track') @Admin('shipping.read')
  trackReturn(@Param('returnId', ParseIntPipe) returnId: number) { return this.shipping.trackReturnPickup(returnId); }

  @Post('shipments/:id/sync') @Admin('shipping.write')
  async sync(@Param('id', ParseIntPipe) id: number) { return { newEvents: await this.shipping.syncShipment(id) }; }

  @Post('shipments/:id/cancel') @Admin('shipping.write')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() b: { reason?: string }, @CurrentPrincipal() p: Principal) {
    const s = await this.shipping.cancelShipment(id, b.reason ?? 'Cancelled by admin');
    await this.audit.record(p, 'shipment.cancel', 'shipment', id, undefined, b);
    return s;
  }

  /** India Post PIN code master import (CSV from data.gov.in). Upserts by row hash, so re-imports are safe. */
  @Post('pincodes/import') @Admin('settings.write') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 80 * 1024 * 1024 } }))
  async importPins(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose the PIN code CSV.');
    const rows = parse(file.buffer, { columns: (h: string[]) => h.map((c) => c.trim().toLowerCase()), skip_empty_lines: true, bom: true, relax_column_count: true }) as Record<string, string>[];
    let inserted = 0; let skipped = 0;
    for (let i = 0; i < rows.length; i += 1000) {
      const batch = rows.slice(i, i + 1000).map((r) => {
        const pincode = String(r.pincode ?? '').trim();
        if (!/^[1-9]\d{5}$/.test(pincode)) { skipped++; return null; }
        const officeName = String(r.officename ?? '').trim();
        return { pincode, officeName, officeType: r.officetype || null, delivery: r.delivery || null, district: String(r.district ?? '').trim(), state: String(r.statename ?? '').trim(),
          latitude: Number.isFinite(Number(r.latitude)) && r.latitude ? Number(r.latitude) : null, longitude: Number.isFinite(Number(r.longitude)) && r.longitude ? Number(r.longitude) : null,
          rowHash: createHash('sha1').update(`${pincode}|${officeName.toLowerCase()}|${String(r.district ?? '').toLowerCase()}`).digest('hex') };
      }).filter((x): x is NonNullable<typeof x> => !!x);
      const res = await this.prisma.pinCode.createMany({ data: batch, skipDuplicates: true });
      inserted += res.count; skipped += batch.length - res.count;
    }
    return { total: rows.length, inserted, skipped };
  }
}
