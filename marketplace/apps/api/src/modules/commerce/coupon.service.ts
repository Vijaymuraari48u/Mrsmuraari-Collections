import { Injectable } from '@nestjs/common';
import { Coupon, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { D, max0, minDec, round2 } from '../../common/money';
import { normaliseCode } from '../../common/util';

export interface PricedLine { productId: number; categoryId: number | null; unitPrice: Prisma.Decimal; quantity: number }
export type CouponCheck = { valid: true; coupon: Coupon; discount: Prisma.Decimal; eligibleSubtotal: Prisma.Decimal } | { valid: false; message: string };

const NON_COUNTING = ['CANCELLED', 'RETURNED', 'REFUNDED'] as const;

/**
 * Faithful port of legacy CouponModel::isValid / calculateDiscount, including
 * messages, so customers see identical behaviour on the new platform.
 */
@Injectable()
export class CouponService {
  constructor(private readonly prisma: PrismaService) {}

  async validate(rawCode: string, cartTotal: Prisma.Decimal, userId: number | null, lines: PricedLine[], shipping: Prisma.Decimal = D(0)): Promise<CouponCheck> {
    const code = normaliseCode(rawCode);
    if (!/^[A-Z0-9]+$/.test(code)) return { valid: false, message: 'Coupon code can contain only letters and numbers.' };
    const coupon = await this.prisma.coupon.findFirst({ where: { code, isActive: true } });
    if (!coupon) return { valid: false, message: 'Invalid or inactive coupon.' };
    const now = new Date();
    if (coupon.validFrom && coupon.validFrom > now) return { valid: false, message: 'Coupon is not active yet.' };
    if (coupon.validUntil && coupon.validUntil < now) return { valid: false, message: 'Coupon has expired.' };
    if (coupon.usageLimit && (await this.successfulUsageCount(coupon.code)) >= coupon.usageLimit) {
      return { valid: false, message: 'This coupon has reached its usage limit.' };
    }
    if (coupon.perUserLimit && userId && (await this.successfulUsageCount(coupon.code, userId)) >= coupon.perUserLimit) {
      return { valid: false, message: 'You have already reached the usage limit for this coupon.' };
    }
    if (D(coupon.minPurchase).greaterThan(0) && cartTotal.lessThan(coupon.minPurchase)) {
      return { valid: false, message: `Minimum order amount is Rs. ${D(coupon.minPurchase).toFixed(2)}.` };
    }
    const elig = await this.customerEligibility(coupon, userId);
    if (elig) return { valid: false, message: elig };
    const eligibleSubtotal = await this.eligibleSubtotal(coupon, lines);
    if (lines.length && eligibleSubtotal.lessThanOrEqualTo(0)) return { valid: false, message: 'This coupon is not applicable to the selected products.' };
    const basis = lines.length ? eligibleSubtotal : cartTotal;
    const discount = this.calculateDiscount(coupon, basis, shipping);
    if (discount.lessThanOrEqualTo(0)) return { valid: false, message: 'This coupon does not apply to the current cart.' };
    return { valid: true, coupon, discount, eligibleSubtotal: basis };
  }

  calculateDiscount(coupon: Pick<Coupon, 'type' | 'amount' | 'maxDiscount' | 'maxShippingDiscount'>, eligibleSubtotal: Prisma.Decimal, shipping: Prisma.Decimal): Prisma.Decimal {
    if (coupon.type === 'percent') {
      let d = round2(eligibleSubtotal.mul(D(coupon.amount)).div(100));
      if (coupon.maxDiscount && d.greaterThan(coupon.maxDiscount)) d = D(coupon.maxDiscount);
      return max0(minDec(d, eligibleSubtotal));
    }
    if (coupon.type === 'free_shipping') {
      let d = shipping;
      if (coupon.maxShippingDiscount && d.greaterThan(coupon.maxShippingDiscount)) d = D(coupon.maxShippingDiscount);
      return max0(d);
    }
    return max0(minDec(D(coupon.amount), eligibleSubtotal));
  }

  async successfulUsageCount(code: string, userId?: number): Promise<number> {
    return this.prisma.order.count({ where: { couponCode: code, status: { notIn: [...NON_COUNTING] }, ...(userId ? { userId } : {}) } });
  }

  private async customerEligibility(coupon: Coupon, userId: number | null): Promise<string | null> {
    const type = coupon.eligibilityType || 'everyone';
    if (type === 'everyone') return null;
    if (!userId) return 'Please log in to use this coupon.';
    const orders = await this.prisma.order.count({ where: { userId, status: { notIn: [...NON_COUNTING] } } });
    if (type === 'new_customers' && orders > 0) return 'This coupon is only for new customers.';
    if (type === 'existing_customers' && orders <= 0) return 'This coupon is only for existing customers.';
    if (type === 'specific_customers' && !((coupon.customerIds as number[] | null) ?? []).map(Number).includes(userId)) {
      return 'This coupon is not available for your account.';
    }
    return null;
  }

  private async eligibleSubtotal(coupon: Coupon, lines: PricedLine[]): Promise<Prisma.Decimal> {
    const sum = (ls: PricedLine[]) => ls.reduce((s, l) => s.add(l.unitPrice.mul(l.quantity)), D(0));
    if (!lines.length || (coupon.applicabilityType || 'entire_store') === 'entire_store') return sum(lines);
    if (coupon.applicabilityType === 'specific_products') {
      const ids = new Set(((coupon.productIds as number[] | null) ?? []).map(Number));
      return sum(lines.filter((l) => ids.has(l.productId)));
    }
    if (coupon.applicabilityType === 'specific_categories') {
      const roots = ((coupon.categoryIds as number[] | null) ?? []).map(Number);
      if (!roots.length) return D(0);
      const all = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
      const ids = new Set(roots);
      let grew = true;
      while (grew) { grew = false; for (const c of all) if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); grew = true; } }
      return sum(lines.filter((l) => l.categoryId !== null && ids.has(l.categoryId)));
    }
    return D(0);
  }

  /** Public "offers" shown on product pages (legacy displayOffersForProduct). */
  async offersForProduct(productId: number, categoryId: number | null) {
    const now = new Date();
    const coupons = await this.prisma.coupon.findMany({
      where: { isActive: true, eligibilityType: 'everyone', affiliateId: null,
        AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validUntil: null }, { validUntil: { gte: now } }] }] },
      orderBy: { amount: 'desc' }, take: 20,
    });
    return coupons.filter((c) => c.applicabilityType === 'entire_store'
      || (c.applicabilityType === 'specific_products' && ((c.productIds as number[]) ?? []).map(Number).includes(productId))
      || (c.applicabilityType === 'specific_categories' && categoryId !== null && ((c.categoryIds as number[]) ?? []).map(Number).includes(categoryId)))
      .slice(0, 5).map((c) => ({ code: c.code, type: c.type, amount: c.amount, minPurchase: c.minPurchase, maxDiscount: c.maxDiscount, campaignName: c.campaignName }));
  }
}
