import { Body, Controller, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { StoreContext } from './store-context';
import { StoresService } from './stores.service';

@Controller()
export class StoresController {
  constructor(private readonly prisma: PrismaService, private readonly stores: StoresService, private readonly audit: AuditService) {}

  /** Public: branding + SEO defaults for the store serving this hostname. */
  @Get('store')
  async current(@StoreContext() storeId: number | null) {
    if (!storeId) return { id: null, name: 'MrsMuraari Collections', branding: {}, seoDefaults: {}, currency: 'INR' };
    return this.prisma.store.findUnique({ where: { id: storeId }, select: { id: true, code: true, name: true, branding: true, seoDefaults: true, currency: true, locale: true } });
  }

  @Get('admin/stores') @Admin('stores.read')
  list() { return this.prisma.store.findMany({ include: { domains: true, _count: { select: { orders: true, products: true } } } }); }

  @Post('admin/stores') @Admin('stores.write')
  async create(@Body() b: { code: string; name: string; branding?: any; seoDefaults?: any; domains?: string[]; isDefault?: boolean }, @CurrentPrincipal() p: Principal) {
    const store = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.store.updateMany({ data: { isDefault: false } });
      return tx.store.create({ data: { code: b.code, name: b.name, branding: b.branding, seoDefaults: b.seoDefaults, isDefault: !!b.isDefault,
        domains: { create: (b.domains ?? []).map((h, i) => ({ hostname: h.toLowerCase(), isPrimary: i === 0 })) } } });
    });
    this.stores.clearCache();
    await this.audit.record(p, 'store.create', 'store', store.id, undefined, b);
    return store;
  }

  @Put('admin/stores/:id') @Admin('stores.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; branding?: any; seoDefaults?: any; isActive?: boolean; domains?: string[]; isDefault?: boolean }, @CurrentPrincipal() p: Principal) {
    const store = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.store.updateMany({ data: { isDefault: false } });
      if (b.domains) {
        await tx.storeDomain.deleteMany({ where: { storeId: id } });
        await tx.storeDomain.createMany({ data: b.domains.map((h, i) => ({ storeId: id, hostname: h.toLowerCase(), isPrimary: i === 0 })) });
      }
      return tx.store.update({ where: { id }, data: { name: b.name, branding: b.branding, seoDefaults: b.seoDefaults, isActive: b.isActive, isDefault: b.isDefault } });
    });
    this.stores.clearCache();
    await this.audit.record(p, 'store.update', 'store', id, undefined, b);
    return store;
  }

  @Put('admin/stores/:id/products') @Admin('stores.write')
  async assignProducts(@Param('id', ParseIntPipe) id: number, @Body() b: { productIds: number[]; isActive?: boolean; priceAdjustPct?: number | null }) {
    for (const productId of b.productIds) {
      await this.prisma.storeProduct.upsert({ where: { storeId_productId: { storeId: id, productId } },
        create: { storeId: id, productId, isActive: b.isActive ?? true, priceAdjustPct: b.priceAdjustPct ?? null },
        update: { isActive: b.isActive ?? true, priceAdjustPct: b.priceAdjustPct ?? null } });
    }
    return { assigned: b.productIds.length };
  }
}
