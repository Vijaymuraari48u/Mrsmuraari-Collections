import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma, SellerType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { JobsService } from '../../common/infra/jobs.service';
import { DomainEvents } from '../../common/events';
import { CartLine, CartService } from '../commerce/cart.service';
import { PricingService } from '../commerce/pricing.service';
import { InventoryService } from '../catalog/inventory.service';
import { RazorpayService } from './razorpay.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { sha256 } from '../../common/crypto';
import { D, round2, toPaise } from '../../common/money';
import { isValidPincode, orderNumber } from '../../common/util';

/** "+91 98765-43210", "098765 43210" or "9876543210" → "9876543210". Spaces, dashes, brackets and the country code are ignored. */
export function indianMobile(raw: string): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

export interface CheckoutInput {
  email?: string; name?: string; phone?: string;
  addressId?: number;
  address?: { firstName?: string; lastName?: string; company?: string; addressLine?: string; addressLine2?: string; landmark?: string;
    city?: string; state?: string; pincode?: string; country?: string; phone?: string };
  paymentMethod: 'cod' | 'razorpay';
  saveAddress?: boolean;
  notes?: string;
}

const PENDING_ONLINE_TTL_MIN = 45;

@Injectable()
export class CheckoutService implements OnModuleInit {
  private readonly log = new Logger('Checkout');

  constructor(
    private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly carts: CartService,
    private readonly pricing: PricingService, private readonly inventory: InventoryService, private readonly razorpay: RazorpayService,
    private readonly lifecycle: OrderLifecycleService, private readonly jobs: JobsService, private readonly events: DomainEvents,
  ) {}

  onModuleInit(): void {
    // Unpaid online orders hold stock; release it if the customer never completes payment.
    this.jobs.register('orders.expire-unpaid', () => this.expireUnpaid());
    void this.jobs.repeat('orders.expire-unpaid', 10 * 60_000);
  }

  private async shippingSnapshot(input: CheckoutInput, userId: number | null) {
    if (input.addressId && userId) {
      const a = await this.prisma.address.findFirst({ where: { id: input.addressId, userId } });
      if (!a) throw new BadRequestException('Selected address was not found.');
      return {
        name: a.recipientName || [a.firstName, a.lastName].filter(Boolean).join(' '), phone: a.phone ?? input.phone ?? '', company: a.company,
        addressLine: a.addressLine ?? a.fullAddress ?? '', addressLine2: a.addressLine2, landmark: a.landmark, city: a.city ?? '', state: a.state ?? '',
        pincode: a.pincode ?? '', country: a.country || 'India',
      };
    }
    const a = input.address ?? {};
    const name = [a.firstName, a.lastName].filter(Boolean).join(' ').trim() || input.name?.trim() || '';
    const s = { name, phone: indianMobile(a.phone || input.phone || ''), company: a.company?.trim() || null, addressLine: (a.addressLine || '').trim(),
      addressLine2: a.addressLine2?.trim() || null, landmark: a.landmark?.trim() || null, city: (a.city || '').trim(), state: (a.state || '').trim(),
      pincode: (a.pincode || '').replace(/\D/g, ''), country: a.country?.trim() || 'India' };
    const missing = (['name', 'phone', 'addressLine', 'city', 'state', 'pincode'] as const).filter((k) => !s[k]);
    if (missing.length) throw new BadRequestException(`Please fill in: ${missing.join(', ')}.`);
    if (!isValidPincode(s.pincode)) throw new BadRequestException('Please enter a valid 6-digit Indian PIN code.');
    if (!/^[6-9]\d{9}$/.test(s.phone)) throw new BadRequestException('Please enter a valid 10-digit mobile number.');
    return s;
  }

  /** Attribution precedence (legacy AffiliateRef::buildOrderAttribution): applied affiliate coupon → customer's referrer → referral code. */
  private async attribution(couponAffiliateId: number | null, couponCode: string | null, userId: number | null, refCode: string | null) {
    if (couponAffiliateId) return { affiliateId: couponAffiliateId, code: couponCode };
    if (userId) {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { affiliateId: true } });
      if (u?.affiliateId) return { affiliateId: u.affiliateId, code: null };
    }
    if (refCode) {
      const c = await this.prisma.coupon.findFirst({ where: { code: refCode, isActive: true, affiliateId: { not: null } } });
      if (c?.affiliateId) return { affiliateId: c.affiliateId, code: refCode };
    }
    return { affiliateId: null, code: null };
  }

  async place(cartToken: string | null, userId: number | null, storeId: number | null, input: CheckoutInput, ip?: string) {
    if (!['cod', 'razorpay'].includes(input.paymentMethod)) throw new BadRequestException('Choose a payment method.');
    if (input.paymentMethod === 'cod' && !(await this.settings.bool('cod_enabled', true, storeId))) throw new BadRequestException('Cash on delivery is not available.');
    if (input.paymentMethod === 'razorpay' && !this.razorpay.configured) throw new BadRequestException('Online payment is temporarily unavailable. Please choose Cash on Delivery.');

    const cart = await this.carts.resolve(cartToken, userId, storeId, false);
    if (!cart) throw new BadRequestException('Your cart is empty.');
    const lines = await this.carts.lines(cart.id, storeId);
    if (!lines.length) throw new BadRequestException('Your cart is empty.');
    for (const l of lines) {
      if (l.available < l.quantity) throw new BadRequestException(l.available > 0
        ? `Only ${l.available} units of "${l.name}" are available. Please update your cart.` : `"${l.name}" is out of stock.`);
    }

    let customer: { name: string; email: string; phone: string | null };
    if (userId) {
      const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      customer = { name: u.name, email: u.email, phone: u.phone };
    } else {
      const email = (input.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Please enter a valid email address.');
      customer = { name: input.name?.trim() || '', email, phone: input.phone?.trim() || null };
    }
    const shipping = await this.shippingSnapshot(input, userId);
    if (!customer.name) customer.name = shipping.name;

    const pricing = await this.pricing.calculate(lines, cart.couponCode, userId, storeId);
    const att = await this.attribution(pricing.coupon?.affiliateId ?? null, pricing.coupon?.code ?? null, userId, cart.affiliateCode);
    const fingerprint = sha256(JSON.stringify({ c: cart.id, l: lines.map((l) => [l.offerId, l.quantity, l.unitPrice.toFixed(2)]), coupon: pricing.coupon?.code ?? null,
      total: pricing.grandTotal.toFixed(2), ship: shipping, pm: input.paymentMethod }));

    // Retry of the same online checkout → reuse the pending order instead of creating duplicates.
    if (input.paymentMethod === 'razorpay') {
      const existing = await this.prisma.order.findFirst({
        where: { checkoutFingerprint: fingerprint, status: OrderStatus.PENDING, paymentStatus: PaymentStatus.PENDING,
          createdAt: { gte: new Date(Date.now() - PENDING_ONLINE_TTL_MIN * 60_000) } },
        include: { payments: { orderBy: { id: 'desc' }, take: 1 } },
      });
      if (existing) return this.razorpayPayload(existing.id, existing.orderNumber, existing.totalAmount, customer, existing.payments[0]?.providerOrderId ?? null);
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({ data: {
        orderNumber: `TMP-${fingerprint.slice(0, 20)}-${Date.now()}`, storeId, userId,
        guestName: userId ? null : customer.name, guestEmail: userId ? null : customer.email, guestPhone: userId ? null : customer.phone,
        status: OrderStatus.PENDING, paymentMethod: input.paymentMethod, paymentStatus: PaymentStatus.PENDING,
        subtotal: pricing.subtotal, discountAmount: pricing.discount, shippingAmount: pricing.shippingBeforeDiscount, taxAmount: pricing.tax,
        totalAmount: pricing.grandTotal, couponCode: pricing.coupon?.code ?? null, shipping: shipping as Prisma.InputJsonValue,
        shippingAddressText: [shipping.addressLine, shipping.addressLine2, shipping.landmark, shipping.city, shipping.state, shipping.pincode].filter(Boolean).join(', '),
        shippingPincode: shipping.pincode, checkoutFingerprint: fingerprint, affiliateId: att.affiliateId, affiliateCouponCode: att.code,
        notes: input.notes?.slice(0, 1000) ?? null,
      } });
      const number = orderNumber(created.id, created.createdAt);
      await tx.order.update({ where: { id: created.id }, data: { orderNumber: number } });

      // One OrderGroup per seller → vendors / suppliers only ever see their own slice.
      const groups = new Map<string, CartLine[]>();
      for (const l of lines) {
        const k = `${l.sellerType}:${l.vendorId ?? ''}:${l.supplierId ?? ''}`;
        groups.set(k, [...(groups.get(k) ?? []), l]);
      }
      for (const [, gl] of groups) {
        const g = await tx.orderGroup.create({ data: { orderId: created.id, sellerType: gl[0].sellerType as SellerType, vendorId: gl[0].vendorId,
          supplierId: gl[0].supplierId, subtotal: gl.reduce((s, l) => s.add(l.unitPrice.mul(l.quantity)), D(0)) } });
        for (const l of gl) {
          await tx.orderItem.create({ data: { orderId: created.id, orderGroupId: g.id, productId: l.productId, variantId: l.variantId, offerId: l.offerId,
            productName: l.name, sku: l.sku, size: l.size, color: l.color, image: l.image, quantity: l.quantity, unitPrice: l.unitPrice,
            lineTotal: round2(l.unitPrice.mul(l.quantity)), gstRate: l.gstRate } });
          await this.inventory.decrement(tx, l.offerId, l.quantity, `order:${number}`);
        }
      }
      await tx.orderHistory.create({ data: { orderId: created.id, status: 'pending', notes: `Order placed (${input.paymentMethod.toUpperCase()})`, actor: userId ? `customer:${userId}` : 'guest' } });
      return { ...created, orderNumber: number };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });

    // Save address for logged-in customers (deferred until payment for online orders, like the legacy flow).
    if (userId && input.saveAddress && !input.addressId && input.paymentMethod === 'cod') await this.saveAddress(userId, shipping);
    await this.prisma.cart.update({ where: { id: cart.id }, data: { email: customer.email, phone: customer.phone } });
    this.events.emit('order.placed', { orderId: order.id });
    for (const l of lines) void this.lowStockCheck(l.offerId, l.productId, l.name);

    if (input.paymentMethod === 'cod') {
      await this.prisma.cart.update({ where: { id: cart.id }, data: { status: 'converted', convertedOrder: order.id } });
      await this.lifecycle.confirm(order.id, 'COD order placed');
      return { orderId: order.id, orderNumber: order.orderNumber, paymentMethod: 'cod', next: `/checkout/success/${order.orderNumber}` };
    }
    return this.razorpayPayload(order.id, order.orderNumber, order.totalAmount, customer, null, ip);
  }

  private async razorpayPayload(orderId: number, number: string, total: Prisma.Decimal, customer: { name: string; email: string; phone: string | null },
    providerOrderId: string | null, _ip?: string) {
    let rzpId = providerOrderId;
    if (!rzpId) {
      const rzp = await this.razorpay.createOrder(toPaise(total), number, { order_id: String(orderId), order_number: number });
      rzpId = rzp.id;
      await this.prisma.payment.create({ data: { orderId, provider: 'razorpay', providerOrderId: rzp.id, amount: total, status: 'created' } });
    }
    return {
      orderId, orderNumber: number, paymentMethod: 'razorpay',
      razorpay: { key: this.razorpay.keyId, orderId: rzpId, amount: toPaise(total), currency: 'INR', name: 'MrsMuraari Collections',
        description: `Order ${number}`, prefill: { name: customer.name, email: customer.email, contact: customer.phone ?? '' } },
    };
  }

  /** Called by the browser after Razorpay Checkout succeeds. Signature-verified and idempotent. */
  async verifyPayment(body: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
    if (!this.razorpay.verifyCheckoutSignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)) {
      throw new BadRequestException('Payment verification failed. If money was deducted it will be reconciled automatically.');
    }
    const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: body.razorpay_order_id }, include: { order: true } });
    if (!payment) throw new BadRequestException('Unknown payment.');
    await this.markPaid(payment.id, body.razorpay_payment_id, null, 'checkout');
    return { orderNumber: payment.order.orderNumber, next: `/checkout/success/${payment.order.orderNumber}` };
  }

  /** Idempotent: safe to call from both checkout callback and webhook. */
  async markPaid(paymentId: number, providerPaymentId: string, paidAmountPaise: number | null, source: string): Promise<void> {
    const result = await this.prisma.$transaction(async (tx) => {
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: true } });
      if (p.status === 'captured') return null;
      if (paidAmountPaise !== null && paidAmountPaise !== toPaise(p.amount)) {
        this.log.error(`Amount mismatch for order ${p.order.orderNumber}: paid ${paidAmountPaise} expected ${toPaise(p.amount)}`);
        await tx.orderHistory.create({ data: { orderId: p.orderId, status: 'payment_review', notes: `Amount mismatch: paid ₹${paidAmountPaise / 100}`, actor: source } });
        return null;
      }
      await tx.payment.update({ where: { id: p.id }, data: { status: 'captured', providerPaymentId } });
      await tx.order.update({ where: { id: p.orderId }, data: { paymentStatus: PaymentStatus.PAID, amountPaid: p.amount } });
      await tx.orderHistory.create({ data: { orderId: p.orderId, status: 'paid', notes: `Payment captured via Razorpay (${source})`, actor: source } });
      return p;
    });
    if (!result) return;
    // If the order had been auto-expired while the customer was paying, re-reserve stock is not possible — flag for admin.
    if (result.order.status === OrderStatus.CANCELLED) {
      await this.prisma.orderHistory.create({ data: { orderId: result.orderId, status: 'payment_review', notes: 'Payment received for an expired order — refund or reinstate manually.', actor: 'system' } });
      return;
    }
    const cart = await this.prisma.cart.findFirst({ where: { status: { in: ['active', 'recovered'] }, OR: [{ userId: result.order.userId ?? -1 }, { email: result.order.guestEmail ?? '__none__' }] }, orderBy: { updatedAt: 'desc' } });
    if (cart) await this.prisma.cart.update({ where: { id: cart.id }, data: { status: 'converted', convertedOrder: result.orderId } });
    if (result.order.userId) {
      const s = result.order.shipping as any;
      const has = await this.prisma.address.count({ where: { userId: result.order.userId, pincode: s.pincode, addressLine: s.addressLine } });
      if (!has) await this.saveAddress(result.order.userId, s);
    }
    this.events.emit('payment.captured', { orderId: result.orderId, amount: result.amount.toNumber() });
    await this.lifecycle.confirm(result.orderId, 'Online payment received');
  }

  private async saveAddress(userId: number, s: any) {
    const count = await this.prisma.address.count({ where: { userId } });
    const [firstName, ...rest] = String(s.name ?? '').split(' ');
    await this.prisma.address.create({ data: { userId, label: 'Home', firstName, lastName: rest.join(' ') || null, recipientName: s.name, company: s.company,
      addressLine: s.addressLine, addressLine2: s.addressLine2, landmark: s.landmark, city: s.city, state: s.state, pincode: s.pincode, country: s.country,
      phone: s.phone, isDefault: count === 0 } });
  }

  private async lowStockCheck(offerId: number, productId: number, name: string) {
    const available = await this.inventory.available(offerId);
    const threshold = await this.settings.num('low_stock_threshold', 10);
    if (available <= threshold) this.events.emit('stock.low', { offerId, productId, name, available });
  }

  async expireUnpaid(): Promise<number> {
    const stale = await this.prisma.order.findMany({
      where: { status: OrderStatus.PENDING, paymentStatus: PaymentStatus.PENDING, paymentMethod: 'razorpay',
        createdAt: { lt: new Date(Date.now() - PENDING_ONLINE_TTL_MIN * 60_000) } },
      select: { id: true }, take: 200,
    });
    for (const o of stale) await this.lifecycle.cancel(o.id, 'Payment not completed (auto-expired)', 'system', { restock: true, silent: true });
    return stale.length;
  }
}
