import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, Get, Injectable, Post, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { safeEqual } from '../../common/crypto';
import { env } from '../../config/env';
import { toNum } from '../../common/money';

const fmt = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().replace('T', ' ').slice(0, 19); // IST "Y-m-d H:i:s" like legacy
const legacyStatus = (s: OrderStatus) => { const l = s.toLowerCase().replace(/_/g, ' '); return l.charAt(0).toUpperCase() + l.slice(1); };
const legacyPayment = (s: PaymentStatus) => ({ PENDING: 'Pending', PAID: 'Paid', FAILED: 'Failed', PARTIALLY_PAID: 'Partially Paid', REFUNDED: 'Refunded', PARTIALLY_REFUNDED: 'Partially Refunded' }[s]);

/**
 * X-BI-API-KEY (or Bearer) auth for the automation dashboard. Unlike the
 * legacy controller there is NO hard-coded fallback key: if neither
 * BI_API_TOKEN nor the bi_api_key setting is configured, every call is refused.
 */
@Injectable()
class BiKeyGuard implements CanActivate {
  constructor(private readonly settings: SettingsService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    const configured = env.biApiToken || (await this.settings.get('bi_api_key')) || '';
    let key = String(req.headers['x-bi-api-key'] ?? '');
    if (!key) key = /Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1] ?? '';
    if (!configured || !key || !safeEqual(key.trim(), configured)) {
      throw new UnauthorizedException({ success: false, error: 'Unauthorized. Missing or invalid X-BI-API-KEY header.', timestamp: fmt(new Date()) });
    }
    return true;
  }
}

/** Contract-compatible port of legacy Api/BiApiController (/api/bi/v1/*). */
@Controller('bi/v1')
@UseGuards(BiKeyGuard)
@SkipThrottle()
export class BiController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('ping')
  async ping() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { success: true, service: 'MrsMuraari Collections BI Gateway', version: '2.0.0', server_time: fmt(new Date()), database: 'connected' };
  }

  @Get('kpi')
  async kpi() {
    const d7 = new Date(Date.now() - 7 * 86400_000); d7.setHours(0, 0, 0, 0);
    const d30 = new Date(Date.now() - 30 * 86400_000); d30.setHours(0, 0, 0, 0);
    const paid = { paymentStatus: PaymentStatus.PAID };
    const [total, paidAll, delivered, cancelled, o30, p30, o7, p7, customers, products, cartsTotal, cartsActive, cartsConverted, cartsRecovered] = await Promise.all([
      this.prisma.order.count(), this.prisma.order.aggregate({ where: paid, _sum: { totalAmount: true }, _count: { _all: true } }),
      this.prisma.order.count({ where: { status: OrderStatus.DELIVERED } }), this.prisma.order.count({ where: { status: OrderStatus.CANCELLED } }),
      this.prisma.order.count({ where: { createdAt: { gte: d30 } } }), this.prisma.order.aggregate({ where: { ...paid, createdAt: { gte: d30 } }, _sum: { totalAmount: true }, _avg: { totalAmount: true } }),
      this.prisma.order.count({ where: { createdAt: { gte: d7 } } }), this.prisma.order.aggregate({ where: { ...paid, createdAt: { gte: d7 } }, _sum: { totalAmount: true } }),
      this.prisma.user.count(), this.prisma.product.count(),
      this.prisma.cart.count(), this.prisma.cart.count({ where: { status: 'active' } }), this.prisma.cart.count({ where: { status: 'converted' } }), this.prisma.cart.count({ where: { status: 'recovered' } }),
    ]);
    return { success: true, summary: {
      total_revenue: toNum(paidAll._sum.totalAmount), total_orders: total, paid_orders: paidAll._count._all, delivered_orders: delivered, cancelled_orders: cancelled,
      revenue_30d: toNum(p30._sum.totalAmount), orders_30d: o30, aov_30d: Math.round(toNum(p30._avg.totalAmount) * 100) / 100,
      revenue_7d: toNum(p7._sum.totalAmount), orders_7d: o7, total_customers: customers, total_products: products,
      cart_stats: { total_logged: cartsTotal, active_or_recent: cartsActive, converted: cartsConverted, recovered: cartsRecovered },
    }, generated_at: fmt(new Date()) };
  }

  @Get('sales-feed')
  async salesFeed(@Query('limit') limit?: string, @Query('since') since?: string) {
    const take = Math.min(Number(limit) || 200, 500);
    const from = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : new Date(Date.now() - 90 * 86400_000);
    const orders = await this.prisma.order.findMany({ where: { createdAt: { gte: from } }, orderBy: { id: 'desc' }, take,
      include: { user: { select: { name: true, email: true } }, payments: { select: { providerOrderId: true }, take: 1, orderBy: { id: 'desc' } } } });
    const feed = orders.map((o) => {
      const ship = (o.shipping ?? {}) as Record<string, string>;
      return {
        order_id: o.orderNumber, raw_id: o.id, date: fmt(o.createdAt), customer_name: o.user?.name || ship.name || 'Guest', customer_email: o.user?.email || o.guestEmail || 'N/A',
        status: legacyStatus(o.status), payment_status: legacyPayment(o.paymentStatus), payment_method: o.paymentMethod,
        subtotal: toNum(o.subtotal), discount: toNum(o.discountAmount), tax: toNum(o.taxAmount), shipping: toNum(o.shippingAmount), total_amount: toNum(o.totalAmount),
        affiliate_id: o.affiliateId, coupon_code: o.couponCode, razorpay_order_id: o.payments[0]?.providerOrderId ?? null,
      };
    });
    return { success: true, count: feed.length, orders: feed };
  }

  @Get('product-analytics')
  async productAnalytics() {
    const top = await this.prisma.$queryRaw<Array<{ product_id: number; product_name: string; units_sold: bigint; gross_revenue: string }>>`
      SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS units_sold, SUM(oi.line_total) AS gross_revenue
      FROM order_items oi INNER JOIN orders o ON o.id = oi.order_id
      WHERE o.payment_status = 'PAID' GROUP BY oi.product_id, oi.product_name ORDER BY units_sold DESC LIMIT 30`;
    const low = await this.prisma.$queryRaw<Array<{ id: number; name: string; slug: string; stock: bigint; price: string; is_featured: number }>>`
      SELECT p.id, p.name, p.slug, COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0) AS stock, p.price_from AS price, p.is_featured
      FROM products p LEFT JOIN offers f ON f.product_id = p.id AND f.is_active = 1 LEFT JOIN inventory i ON i.offer_id = f.id
      WHERE p.status IN ('ACTIVE','OUT_OF_STOCK') GROUP BY p.id HAVING stock <= 5 ORDER BY stock ASC LIMIT 20`;
    return { success: true,
      top_products: top.map((t) => ({ product_id: t.product_id, product_name: t.product_name, units_sold: Number(t.units_sold), gross_revenue: Number(t.gross_revenue) })),
      low_stock: low.map((l) => ({ ...l, stock: Number(l.stock), price: Number(l.price ?? 0), is_featured: Number(l.is_featured) })) };
  }

  @Get('affiliate-analytics')
  async affiliateAnalytics() {
    const rows = await this.prisma.$queryRaw<Array<{ aff_id: number; orders_count: bigint; total_sales: string; paid_orders: bigint }>>`
      SELECT affiliate_id AS aff_id, COUNT(*) AS orders_count, SUM(CASE WHEN payment_status = 'PAID' THEN total_amount ELSE 0 END) AS total_sales,
             SUM(CASE WHEN payment_status = 'PAID' THEN 1 ELSE 0 END) AS paid_orders
      FROM orders WHERE affiliate_id IS NOT NULL AND affiliate_id > 0 GROUP BY affiliate_id ORDER BY total_sales DESC`;
    return { success: true, affiliate_orders: rows.map((r) => ({ aff_id: r.aff_id, orders_count: Number(r.orders_count), total_sales: Number(r.total_sales), paid_orders: Number(r.paid_orders) })) };
  }

  @Get('reviews-enquiries')
  async reviewsEnquiries() {
    const [reviews, inquiries] = await Promise.all([
      this.prisma.review.findMany({ orderBy: { id: 'desc' }, take: 25, include: { product: { select: { name: true } } } }),
      this.prisma.contactInquiry.findMany({ orderBy: { id: 'desc' }, take: 20 }),
    ]);
    return { success: true, reviews: reviews.map(({ product, ...r }) => ({ ...r, product_name: product?.name ?? null, review_text: r.body, review_status: r.status })), inquiries };
  }

  @Get('abandoned-carts/pending')
  async abandonedPending(@Query('hours') hours?: string) {
    const h = Math.max(1, Number(hours) || 24);
    const recent = new Date(Date.now() - h * 3600_000); const old = new Date(Date.now() - 72 * 3600_000);
    const carts = await this.prisma.cart.findMany({
      where: { status: { in: ['active', 'abandoned'] }, updatedAt: { lte: recent, gte: old }, reminderCount: 0, reminderSentAt: null,
        email: { not: null }, NOT: { email: '' }, marketingConsent: true, items: { some: {} } },
      orderBy: { updatedAt: 'asc' }, take: 50,
      include: { items: { include: { offer: { include: { product: { select: { name: true, image: true } }, variant: { select: { size: true, color: true, image: true } } } } } } },
    });
    const out: unknown[] = [];
    for (const c of carts) {
      const purchased = await this.prisma.order.count({ where: { paymentStatus: PaymentStatus.PAID, createdAt: { gte: c.updatedAt },
        OR: [{ guestEmail: c.email }, ...(c.userId ? [{ userId: c.userId }] : [])] } });
      if (purchased) { await this.prisma.cart.update({ where: { id: c.id }, data: { status: 'converted' } }); continue; }
      const items = c.items.map((i) => ({ name: i.offer.product.name, image: i.offer.variant.image ?? i.offer.product.image, quantity: i.quantity, price: toNum(i.offer.price),
        size: i.offer.variant.size, color: i.offer.variant.color }));
      const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
      out.push({ id: c.id, session_id: c.token, user_id: c.userId, customer_email: c.email, customer_phone: c.phone, customer_name: c.customerName,
        cart_data: JSON.stringify(items), cart_total: Math.round(total * 100) / 100, item_count: items.reduce((s, i) => s + i.quantity, 0),
        recovery_token: c.token, status: c.status, last_activity_at: fmt(c.updatedAt) });
    }
    return { success: true, count: out.length, carts: out };
  }

  @Post('abandoned-carts/mark-sent')
  async markSent(@Body() b: { cart_id?: string | number; recipient_email?: string; recipient_name?: string; subject?: string }) {
    const id = Number(b.cart_id);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException({ success: false, error: 'Invalid cart_id' });
    await this.prisma.cart.update({ where: { id }, data: { status: 'abandoned', reminderCount: 1, reminderSentAt: new Date() } });
    await this.prisma.notification.create({ data: { audience: 'admin', type: 'automation.cart_reminder', title: 'Abandoned cart reminder sent',
      body: `${b.recipient_email ?? ''} — ${b.subject ?? ''}`.slice(0, 500), data: { cartId: id } } });
    return { success: true, message: 'Cart reminder marked sent successfully.' };
  }
}

export { BiKeyGuard };
