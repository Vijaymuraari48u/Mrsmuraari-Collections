import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { Auth, CustomerId, OptionalAuth } from '../../common/auth/auth.guard';
import { StoreContext } from '../stores/store-context';
import { StorageService } from '../../common/infra/storage.service';
import { CartService } from './cart.service';
import { CouponService } from './coupon.service';

@Controller('cart')
export class CartController {
  constructor(private readonly carts: CartService) {}

  private async cart(token: string | undefined, userId: number | null, storeId: number | null) {
    return (await this.carts.resolve(token ?? null, userId, storeId))!;
  }

  @Get() @OptionalAuth('customer')
  async view(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null) {
    const c = await this.cart(token, userId, storeId);
    return this.carts.view(c.id, userId, storeId);
  }

  @Post('items') @OptionalAuth('customer')
  async add(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null,
    @Body() b: { offerId: number; quantity?: number }) {
    if (!Number.isInteger(Number(b.offerId))) throw new BadRequestException('Choose a size/colour first.');
    const c = await this.cart(token, userId, storeId);
    await this.carts.add(c.id, Number(b.offerId), Number(b.quantity ?? 1));
    return this.carts.view(c.id, userId, storeId);
  }

  @Put('items/:itemId') @OptionalAuth('customer')
  async update(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null,
    @Param('itemId', ParseIntPipe) itemId: number, @Body() b: { quantity: number }) {
    const c = await this.cart(token, userId, storeId);
    await this.carts.setQuantity(c.id, itemId, Number(b.quantity));
    return this.carts.view(c.id, userId, storeId);
  }

  @Delete('items/:itemId') @OptionalAuth('customer')
  async remove(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null,
    @Param('itemId', ParseIntPipe) itemId: number) {
    const c = await this.cart(token, userId, storeId);
    await this.carts.remove(c.id, itemId);
    return this.carts.view(c.id, userId, storeId);
  }

  @Post('coupon') @OptionalAuth('customer')
  async coupon(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null, @Body() b: { code: string }) {
    const c = await this.cart(token, userId, storeId);
    await this.carts.applyCoupon(c.id, b.code, userId, storeId);
    return this.carts.view(c.id, userId, storeId);
  }

  @Delete('coupon') @OptionalAuth('customer')
  async removeCoupon(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null) {
    const c = await this.cart(token, userId, storeId);
    await this.carts.removeCoupon(c.id);
    return this.carts.view(c.id, userId, storeId);
  }

  @Post('referral') @OptionalAuth('customer')
  async referral(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null, @Body() b: { code: string }) {
    const c = await this.cart(token, userId, storeId);
    return { accepted: await this.carts.captureReferral(c.id, b.code), token: c.token };
  }

  /** Capture contact details at checkout (used for abandoned-cart reminders only with consent). */
  @Post('contact') @OptionalAuth('customer')
  async contact(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null,
    @Body() b: { email?: string; phone?: string; name?: string; marketingConsent?: boolean }) {
    const c = await this.cart(token, userId, storeId);
    const email = String(b.email ?? '').trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Please enter a valid email address.');
    await this.carts.setContact(c.id, { email: email || null, phone: String(b.phone ?? '').replace(/[^\d+]/g, '').slice(0, 15) || null, name: String(b.name ?? '').trim().slice(0, 120) || null, consent: !!b.marketingConsent });
    return { ok: true };
  }

  /** Abandoned-cart email link: restores the cart for this token. */
  @Get('restore/:token')
  async restore(@Param('token') token: string) {
    const c = await this.carts.restoreByToken(token);
    if (!c) throw new BadRequestException('This cart link has expired.');
    return { token: c.token };
  }

  /** One-click unsubscribe from abandoned-cart reminders (link in the reminder email). */
  @Post('unsubscribe/:token')
  async unsubscribe(@Param('token') token: string) {
    await this.carts.unsubscribe(token);
    return { ok: true, message: 'You will no longer receive cart reminder emails.' };
  }
}

@Controller('wishlist')
@Auth('customer')
export class WishlistController {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  @Get()
  async list(@CustomerId() userId: number) {
    const rows = await this.prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' },
      include: { product: { select: { id: true, name: true, slug: true, image: true, priceFrom: true, mrpFrom: true, inStock: true, category: { select: { slug: true } } } } } });
    return rows.map((r) => ({ ...r, product: { ...r.product, image: this.storage.url(r.product.image) } }));
  }

  @Post()
  async add(@CustomerId() userId: number, @Body() b: { productId: number }) {
    await this.prisma.wishlistItem.upsert({ where: { userId_productId: { userId, productId: Number(b.productId) } }, create: { userId, productId: Number(b.productId) }, update: {} });
    return { ok: true };
  }

  @Delete(':productId')
  async remove(@CustomerId() userId: number, @Param('productId', ParseIntPipe) productId: number) {
    await this.prisma.wishlistItem.deleteMany({ where: { userId, productId } });
    return { ok: true };
  }
}

@Controller('offers')
export class OffersController {
  constructor(private readonly coupons: CouponService, private readonly prisma: PrismaService) {}

  @Get('product/:id')
  async forProduct(@Param('id', ParseIntPipe) id: number) {
    const p = await this.prisma.product.findUnique({ where: { id }, select: { categoryId: true } });
    return p ? this.coupons.offersForProduct(id, p.categoryId) : [];
  }
}

