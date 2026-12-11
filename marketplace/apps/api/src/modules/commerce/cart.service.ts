import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProductStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { InventoryService } from '../catalog/inventory.service';
import { StorageService } from '../../common/infra/storage.service';
import { PricingService } from './pricing.service';
import { CouponService, PricedLine } from './coupon.service';
import { D, round2 } from '../../common/money';
import { normaliseCode, randomTokenSafe } from './cart.util';

export interface CartLine extends PricedLine {
  itemId: number; offerId: number; variantId: number; sku: string; name: string; slug: string; categorySlug: string | null;
  image: string | null; size: string | null; color: string | null; mrp: Prisma.Decimal; available: number; sellerType: string;
  vendorId: number | null; supplierId: number | null; sellerName: string; gstRate: Prisma.Decimal | null; weightKg: Prisma.Decimal | null;
}

const MAX_QTY = 20;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService, private readonly inventory: InventoryService, private readonly pricing: PricingService,
    private readonly coupons: CouponService, private readonly storage: StorageService) {}

  /** Returns the active cart for this token/user, creating one when needed. */
  async resolve(token: string | null, userId: number | null, storeId: number | null, create = true) {
    if (userId) {
      const userCart = await this.prisma.cart.findFirst({ where: { userId, status: { in: ['active', 'recovered'] } }, orderBy: { updatedAt: 'desc' } });
      const guest = token ? await this.prisma.cart.findFirst({ where: { token, status: { in: ['active', 'recovered'] }, userId: null } }) : null;
      if (guest && userCart && guest.id !== userCart.id) { await this.merge(guest.id, userCart.id); return userCart; }
      if (guest && !userCart) return this.prisma.cart.update({ where: { id: guest.id }, data: { userId } });
      if (userCart) return userCart;
    } else if (token) {
      const c = await this.prisma.cart.findFirst({ where: { token, status: { in: ['active', 'recovered'] } } });
      if (c) return c;
    }
    if (!create) return null;
    return this.prisma.cart.create({ data: { token: randomTokenSafe(), userId, storeId } });
  }

  private async merge(fromId: number, intoId: number) {
    const items = await this.prisma.cartItem.findMany({ where: { cartId: fromId } });
    for (const it of items) {
      await this.prisma.cartItem.upsert({ where: { cartId_offerId: { cartId: intoId, offerId: it.offerId } },
        create: { cartId: intoId, offerId: it.offerId, quantity: it.quantity }, update: { quantity: { increment: it.quantity } } });
    }
    const from = await this.prisma.cart.findUnique({ where: { id: fromId } });
    await this.prisma.cart.update({ where: { id: intoId }, data: { affiliateCode: from?.affiliateCode ?? undefined, couponCode: from?.couponCode ?? undefined } });
    await this.prisma.cart.update({ where: { id: fromId }, data: { status: 'merged' } });
  }

  async lines(cartId: number, storeId: number | null = null): Promise<CartLine[]> {
    const items = await this.prisma.cartItem.findMany({
      where: { cartId }, orderBy: { id: 'asc' },
      include: { offer: { include: { variant: true, vendor: { select: { displayName: true, status: true } }, supplier: { select: { name: true } },
        product: { select: { id: true, name: true, slug: true, image: true, status: true, categoryId: true, gstRate: true, weightKg: true, category: { select: { slug: true } },
          stores: storeId ? { where: { storeId } } : false } } } } },
    });
    const avail = await this.inventory.availableMany(items.map((i) => i.offerId));
    return items.map((i) => {
      const o = i.offer; const p = o.product;
      const adj = storeId && (p as any).stores?.[0]?.priceAdjustPct ? D((p as any).stores[0].priceAdjustPct) : null;
      const unitPrice = adj ? round2(D(o.price).mul(D(100).add(adj)).div(100)) : D(o.price);
      const sellable = o.isActive && o.approvalStatus === 'approved' && p.status === ProductStatus.ACTIVE && o.variant.isActive && (!o.vendor || o.vendor.status === 'APPROVED');
      return {
        itemId: i.id, offerId: o.id, variantId: o.variantId, productId: p.id, categoryId: p.categoryId, sku: o.variant.sku, name: p.name, slug: p.slug,
        categorySlug: p.category?.slug ?? null, image: this.storage.url(o.variant.image || p.image), size: o.variant.size, color: o.variant.color,
        unitPrice, mrp: D(o.mrp), quantity: i.quantity, available: sellable ? avail.get(o.id) ?? 0 : 0, sellerType: o.sellerType,
        vendorId: o.vendorId, supplierId: o.supplierId, sellerName: o.vendor?.displayName ?? o.supplier?.name ?? 'MrsMuraari',
        gstRate: p.gstRate, weightKg: p.weightKg,
      };
    });
  }

  async add(cartId: number, offerId: number, quantity: number) {
    const q = Math.floor(quantity);
    if (!Number.isFinite(q) || q < 1) throw new BadRequestException('Quantity must be at least 1.');
    const offer = await this.prisma.offer.findUnique({ where: { id: offerId }, include: { product: { select: { status: true, name: true } } } });
    if (!offer || !offer.isActive || offer.approvalStatus !== 'approved' || offer.product.status !== ProductStatus.ACTIVE) throw new NotFoundException('This item is no longer available.');
    const existing = await this.prisma.cartItem.findUnique({ where: { cartId_offerId: { cartId, offerId } } });
    const want = Math.min(MAX_QTY, (existing?.quantity ?? 0) + q);
    const available = await this.inventory.available(offerId);
    if (available <= 0) throw new BadRequestException(`"${offer.product.name}" is out of stock.`);
    if (want > available) throw new BadRequestException(`Only ${available} unit(s) of "${offer.product.name}" are available.`);
    await this.prisma.cartItem.upsert({ where: { cartId_offerId: { cartId, offerId } }, create: { cartId, offerId, quantity: want }, update: { quantity: want } });
    await this.prisma.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
  }

  async setQuantity(cartId: number, itemId: number, quantity: number) {
    const item = await this.prisma.cartItem.findFirst({ where: { id: itemId, cartId } });
    if (!item) throw new NotFoundException('Item not in cart');
    if (quantity <= 0) { await this.prisma.cartItem.delete({ where: { id: itemId } }); return; }
    const available = await this.inventory.available(item.offerId);
    if (quantity > available) throw new BadRequestException(`Only ${available} unit(s) available.`);
    await this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity: Math.min(MAX_QTY, Math.floor(quantity)) } });
  }

  async remove(cartId: number, itemId: number) {
    await this.prisma.cartItem.deleteMany({ where: { id: itemId, cartId } });
  }

  async applyCoupon(cartId: number, code: string, userId: number | null, storeId: number | null) {
    const lines = await this.lines(cartId, storeId);
    if (!lines.length) throw new BadRequestException('Your cart is empty.');
    const pricing = await this.pricing.calculate(lines, null, userId, storeId);
    const v = await this.coupons.validate(code, pricing.subtotal, userId, lines, pricing.shippingBeforeDiscount);
    if (!v.valid) throw new BadRequestException(v.message);
    await this.prisma.cart.update({ where: { id: cartId }, data: { couponCode: v.coupon.code } });
  }

  async setContact(cartId: number, d: { email: string | null; phone: string | null; name: string | null; consent: boolean }) {
    await this.prisma.cart.update({ where: { id: cartId }, data: { email: d.email ?? undefined, phone: d.phone ?? undefined, customerName: d.name ?? undefined, marketingConsent: d.consent } });
  }

  /** Abandoned-cart link: reopen a reminded cart; it counts as recovered and stays usable. */
  async restoreByToken(token: string) {
    const cart = await this.prisma.cart.findFirst({ where: { token: String(token).slice(0, 64), status: { in: ['active', 'abandoned', 'recovered'] } } });
    if (!cart) return null;
    if (cart.status === 'abandoned') return this.prisma.cart.update({ where: { id: cart.id }, data: { status: 'recovered' } });
    return cart;
  }

  async unsubscribe(token: string) {
    const cart = await this.prisma.cart.findUnique({ where: { token: String(token).slice(0, 64) } });
    if (!cart) return;
    await this.prisma.cart.updateMany({ where: { OR: [{ id: cart.id }, ...(cart.email ? [{ email: cart.email }] : [])] }, data: { marketingConsent: false } });
  }

  async removeCoupon(cartId: number) { await this.prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } }); }

  /** Affiliate referral (?ref=CODE): remember the code and auto-apply the referral coupon if none is set. */
  async captureReferral(cartId: number, rawCode: string) {
    const code = normaliseCode(rawCode);
    if (!code || !/^[A-Z0-9]+$/.test(code)) return false;
    const coupon = await this.prisma.coupon.findFirst({ where: { code, isActive: true, affiliateId: { not: null } } });
    const affiliate = coupon ? await this.prisma.affiliate.findFirst({ where: { id: coupon.affiliateId!, status: 'approved' } }) : null;
    if (!coupon || !affiliate) return false;
    const cart = await this.prisma.cart.update({ where: { id: cartId }, data: { affiliateCode: code } });
    if (!cart.couponCode) await this.prisma.cart.update({ where: { id: cartId }, data: { couponCode: code } });
    return true;
  }

  async view(cartId: number, userId: number | null, storeId: number | null) {
    const cart = await this.prisma.cart.findUniqueOrThrow({ where: { id: cartId } });
    const lines = await this.lines(cartId, storeId);
    const pricing = await this.pricing.calculate(lines, cart.couponCode, userId, storeId);
    if (pricing.couponRemoved && cart.couponCode) await this.prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } });
    return {
      token: cart.token,
      items: lines.map((l) => ({ itemId: l.itemId, offerId: l.offerId, productId: l.productId, name: l.name, slug: l.slug, categorySlug: l.categorySlug,
        image: l.image, size: l.size, color: l.color, sku: l.sku, unitPrice: l.unitPrice.toNumber(), mrp: l.mrp.toNumber(), quantity: l.quantity,
        lineTotal: l.unitPrice.mul(l.quantity).toNumber(), available: l.available, sellerName: l.sellerName, outOfStock: l.available < l.quantity })),
      pricing: this.pricing.serialize(pricing), affiliateCode: cart.affiliateCode,
    };
  }
}
