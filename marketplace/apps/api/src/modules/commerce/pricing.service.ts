import { Injectable } from '@nestjs/common';
import { Coupon, Prisma } from '@prisma/client';
import { SettingsService } from '../../common/settings.service';
import { D, round2 } from '../../common/money';
import { CouponService, PricedLine } from './coupon.service';

export interface PricingResult {
  subtotal: Prisma.Decimal; shipping: Prisma.Decimal; shippingBeforeDiscount: Prisma.Decimal; shippingDiscount: Prisma.Decimal;
  shippingCharge: Prisma.Decimal; threshold: Prisma.Decimal; taxPercent: Prisma.Decimal; tax: Prisma.Decimal; discount: Prisma.Decimal;
  coupon: Coupon | null; couponRemoved: boolean; couponMessage: string | null; grandTotal: Prisma.Decimal;
}

/** Port of legacy PricingService::fromSubtotal — same settings keys, same order of operations. */
@Injectable()
export class PricingService {
  constructor(private readonly settings: SettingsService, private readonly coupons: CouponService) {}

  async calculate(lines: PricedLine[], couponCode: string | null, userId: number | null, storeId: number | null = null): Promise<PricingResult> {
    const subtotal = lines.reduce((s, l) => s.add(l.unitPrice.mul(l.quantity)), D(0));
    const shippingCharge = D(await this.settings.num('shipping_charge', 0, storeId));
    const threshold = D(await this.settings.num('free_shipping_threshold', 0, storeId));
    let shippingBeforeDiscount = D(0);
    if (shippingCharge.greaterThan(0) && (threshold.lessThanOrEqualTo(0) || subtotal.lessThan(threshold))) shippingBeforeDiscount = shippingCharge;
    const taxPercent = D(await this.settings.num('tax_percent', 0, storeId));
    const tax = round2(subtotal.mul(taxPercent).div(100));

    let discount = D(0); let shippingDiscount = D(0); let coupon: Coupon | null = null;
    let couponRemoved = false; let couponMessage: string | null = null;
    if (couponCode) {
      const v = await this.coupons.validate(couponCode, subtotal, userId, lines, shippingBeforeDiscount);
      if (v.valid) {
        coupon = v.coupon; discount = v.discount;
        if (coupon.type === 'free_shipping') shippingDiscount = Prisma.Decimal.min(discount, shippingBeforeDiscount);
      } else { couponRemoved = true; couponMessage = v.message; }
    }
    const shipping = Prisma.Decimal.max(0, shippingBeforeDiscount.sub(shippingDiscount));
    let grandTotal = subtotal.add(shippingBeforeDiscount).add(tax).sub(discount);
    if (grandTotal.isNegative()) grandTotal = D(0);
    return { subtotal, shipping, shippingBeforeDiscount, shippingDiscount, shippingCharge, threshold, taxPercent, tax, discount, coupon, couponRemoved, couponMessage, grandTotal };
  }

  serialize(p: PricingResult) {
    return {
      subtotal: p.subtotal.toNumber(), shipping: p.shipping.toNumber(), shippingBeforeDiscount: p.shippingBeforeDiscount.toNumber(),
      shippingDiscount: p.shippingDiscount.toNumber(), freeShippingThreshold: p.threshold.toNumber(), taxPercent: p.taxPercent.toNumber(),
      tax: p.tax.toNumber(), discount: p.discount.toNumber(), grandTotal: p.grandTotal.toNumber(),
      coupon: p.coupon ? { code: p.coupon.code, type: p.coupon.type, amount: p.coupon.amount.toNumber() } : null,
      couponRemoved: p.couponRemoved, couponMessage: p.couponMessage,
    };
  }
}
