import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { CouponService } from '../commerce/coupon.service';
import { normaliseCode, pageParams, toPage } from '../../common/util';
import { toNum } from '../../common/money';

const AFFILIATE_MARKER = 'affi-managed:';
const TYPES = ['percent', 'fixed', 'free_shipping'];
const APPLICABILITY = ['entire_store', 'specific_products', 'specific_categories'];
const ELIGIBILITY = ['everyone', 'new', 'existing', 'specific'];

interface CouponInput {
  code: string; campaignName?: string; internalDescription?: string; type: string; amount?: number | string; maxDiscount?: number | string | null;
  maxShippingDiscount?: number | string | null; minPurchase?: number | string; applicabilityType?: string; eligibilityType?: string;
  validFrom?: string | null; validUntil?: string | null; usageLimit?: number | string | null; perUserLimit?: number | string | null; isActive?: boolean;
  productIds?: number[]; categoryIds?: number[]; customerIds?: number[]; storeId?: number | null;
}

const optNum = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v));
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

/** General (non-affiliate) coupon management, same rules/messages as legacy Admin\CouponController. */
@Controller('admin/coupons')
export class AdminCouponsController {
  constructor(private readonly prisma: PrismaService, private readonly coupons: CouponService, private readonly audit: AuditService) {}

  /** Affiliate-managed coupons are owned by the affiliate programme and hidden here. */
  // NULL-safe: in SQL, NOT (NULL LIKE 'x%') is NULL, so coupons without an internal note must be matched explicitly.
  private readonly general: Prisma.CouponWhereInput = { affiliateId: null, OR: [{ internalDescription: null }, { NOT: { internalDescription: { startsWith: AFFILIATE_MARKER } } }] };

  private async find(id: number) {
    const c = await this.prisma.coupon.findFirst({ where: { id, ...this.general } });
    if (!c) throw new NotFoundException('Coupon not found.');
    return c;
  }

  @Get() @Admin('coupons.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.CouponWhereInput = { AND: [this.general, q.q ? { OR: [{ code: { contains: q.q } }, { campaignName: { contains: q.q } }] } : {},
      q.status === 'active' ? { isActive: true } : q.status === 'inactive' ? { isActive: false } : {}] };
    const [items, total] = await Promise.all([this.prisma.coupon.findMany({ where, orderBy: { id: 'desc' }, skip, take: pageSize }), this.prisma.coupon.count({ where })]);
    const withUsage = await Promise.all(items.map(async (c) => ({ ...c, successfulUses: await this.coupons.successfulUsageCount(c.code) })));
    return toPage(withUsage, total, page, pageSize);
  }

  @Get(':id') @Admin('coupons.read')
  get(@Param('id', ParseIntPipe) id: number) { return this.find(id); }

  @Get(':id/usage') @Admin('coupons.read')
  async usage(@Param('id', ParseIntPipe) id: number) {
    const c = await this.find(id);
    const orders = await this.prisma.order.findMany({ where: { couponCode: c.code }, orderBy: { id: 'desc' }, take: 200,
      select: { id: true, orderNumber: true, status: true, discountAmount: true, totalAmount: true, createdAt: true, guestEmail: true, user: { select: { name: true, email: true } } } });
    const counted = orders.filter((o) => !['CANCELLED', 'RETURNED', 'REFUNDED'].includes(o.status));
    return { coupon: c, summary: { uses: counted.length, discountGiven: counted.reduce((s, o) => s + toNum(o.discountAmount), 0), revenue: counted.reduce((s, o) => s + toNum(o.totalAmount), 0) },
      rows: orders.map((o) => ({ ...o, discountAmount: toNum(o.discountAmount), totalAmount: toNum(o.totalAmount) })) };
  }

  private async data(b: CouponInput, id?: number): Promise<Prisma.CouponUncheckedCreateInput> {
    const code = normaliseCode(b.code);
    if (!/^[A-Z0-9]+$/.test(code)) throw new BadRequestException('Coupon code can contain only letters and numbers. Spaces are not allowed.');
    const existing = await this.prisma.coupon.findUnique({ where: { code } });
    if (existing && existing.id !== id) throw new BadRequestException('Coupon code already exists.');
    if (!TYPES.includes(b.type)) throw new BadRequestException('Invalid coupon type.');
    const applicabilityType = b.applicabilityType || 'entire_store';
    const eligibilityType = b.eligibilityType || 'everyone';
    if (!APPLICABILITY.includes(applicabilityType) || !ELIGIBILITY.includes(eligibilityType)) throw new BadRequestException('Invalid applicability or eligibility.');
    const internalDescription = b.internalDescription?.trim() || null;
    if (internalDescription && internalDescription.toLowerCase().startsWith(AFFILIATE_MARKER)) throw new BadRequestException(`Internal description cannot start with "${AFFILIATE_MARKER}".`);
    const validFrom = b.validFrom ? new Date(b.validFrom) : null; const validUntil = b.validUntil ? new Date(b.validUntil) : null;
    if (validFrom && validUntil && validFrom > validUntil) throw new BadRequestException('Valid Until must be after Valid From.');
    const amount = b.type === 'free_shipping' ? 0 : Number(b.amount ?? 0);
    if (b.type !== 'free_shipping' && !(amount > 0)) throw new BadRequestException('Enter a discount amount greater than zero.');
    if (b.type === 'percent' && amount > 100) throw new BadRequestException('A percentage discount cannot exceed 100%.');
    const productIds = ids(b.productIds); const categoryIds = ids(b.categoryIds); const customerIds = ids(b.customerIds);
    if (applicabilityType === 'specific_products' && !productIds.length) throw new BadRequestException('Select at least one product.');
    if (applicabilityType === 'specific_categories' && !categoryIds.length) throw new BadRequestException('Select at least one category.');
    if (eligibilityType === 'specific' && !customerIds.length) throw new BadRequestException('Select at least one customer.');
    return {
      code, campaignName: b.campaignName?.trim() || null, internalDescription, type: b.type, amount,
      maxDiscount: b.type === 'percent' ? optNum(b.maxDiscount) : null, maxShippingDiscount: b.type === 'free_shipping' ? optNum(b.maxShippingDiscount) : null,
      minPurchase: optNum(b.minPurchase) ?? 0, applicabilityType, eligibilityType, validFrom, validUntil,
      usageLimit: optNum(b.usageLimit), perUserLimit: optNum(b.perUserLimit), isActive: !!b.isActive, storeId: b.storeId ?? null,
      productIds, categoryIds, customerIds,
    };
  }

  @Post() @Admin('coupons.write')
  async create(@Body() b: CouponInput, @CurrentPrincipal() p: Principal) {
    const c = await this.prisma.coupon.create({ data: await this.data(b) });
    await this.audit.record(p, 'coupon.create', 'coupon', c.id, undefined, c);
    return c;
  }

  @Put(':id') @Admin('coupons.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: CouponInput, @CurrentPrincipal() p: Principal) {
    const before = await this.find(id);
    const c = await this.prisma.coupon.update({ where: { id }, data: await this.data(b, id) });
    await this.audit.record(p, 'coupon.update', 'coupon', id, before, c);
    return c;
  }

  @Post(':id/toggle') @Admin('coupons.write')
  async toggle(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const c = await this.find(id);
    await this.audit.record(p, 'coupon.toggle', 'coupon', id);
    return this.prisma.coupon.update({ where: { id }, data: { isActive: !c.isActive } });
  }

  @Post(':id/duplicate') @Admin('coupons.write')
  async duplicate(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...src } = await this.find(id);
    const base = `${src.code.replace(/[^A-Z0-9]/g, '')}COPY`;
    let code = base; let i = 1;
    while (await this.prisma.coupon.findUnique({ where: { code } })) code = `${base}${i++}`;
    const c = await this.prisma.coupon.create({ data: { ...src, code, usageCount: 0, isActive: false,
      productIds: src.productIds ?? Prisma.JsonNull, categoryIds: src.categoryIds ?? Prisma.JsonNull, customerIds: src.customerIds ?? Prisma.JsonNull } });
    await this.audit.record(p, 'coupon.duplicate', 'coupon', c.id, undefined, { from: id });
    return { ...c, message: `Coupon duplicated as ${code}.` };
  }

  @Delete(':id') @Admin('coupons.write')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const c = await this.find(id);
    if ((await this.coupons.successfulUsageCount(c.code)) > 0) {
      await this.prisma.coupon.update({ where: { id }, data: { isActive: false } });
      return { ok: false, message: 'Coupon has order history, so it was disabled instead of deleted.' };
    }
    await this.prisma.coupon.delete({ where: { id } });
    await this.audit.record(p, 'coupon.delete', 'coupon', id, c);
    return { ok: true, message: 'Coupon deleted successfully.' };
  }
}
