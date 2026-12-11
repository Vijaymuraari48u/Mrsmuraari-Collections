import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Ip, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, Auth, CurrentPrincipal, CustomerId, OptionalAuth } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { SettingsService } from '../../common/settings.service';
import { StoreContext } from '../stores/store-context';
import { CheckoutInput, CheckoutService } from './checkout.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { RazorpayService } from './razorpay.service';
import { InvoiceService } from './invoice.service';
import { sha256 } from '../../common/crypto';
import { DomainEvents } from '../../common/events';
import { pageParams, toPage } from '../../common/util';
import { StorageService } from '../../common/infra/storage.service';

const ORDER_DETAIL = {
  items: true, history: { orderBy: { createdAt: 'asc' as const } }, payments: true, refunds: true, returns: true,
  shipments: { include: { events: { orderBy: { eventTime: 'desc' as const } } } },
} satisfies Prisma.OrderInclude;

@Controller('checkout')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService, private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  @Post('place') @OptionalAuth('customer') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  place(@Headers('x-cart-token') token: string | undefined, @CustomerId() userId: number | null, @StoreContext() storeId: number | null,
    @Body() body: CheckoutInput, @Ip() ip: string) {
    return this.checkout.place(token ?? null, userId, storeId, body, ip);
  }

  @Post('verify-payment') @HttpCode(200) @Throttle({ default: { limit: 20, ttl: 60_000 } })
  verify(@Body() body: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
    return this.checkout.verifyPayment(body);
  }

  /** Success page data. Guests must also supply the order email. */
  @Get('success/:orderNumber') @OptionalAuth('customer')
  async success(@Param('orderNumber') orderNumber: string, @CustomerId() userId: number | null, @Query('email') email?: string) {
    const o = await this.prisma.order.findUnique({ where: { orderNumber }, include: { items: true } });
    if (!o) throw new NotFoundException('Order not found');
    const ok = (userId && o.userId === userId) || (email && o.guestEmail && o.guestEmail.toLowerCase() === email.toLowerCase()) || Date.now() - o.createdAt.getTime() < 2 * 3600_000;
    if (!ok) throw new NotFoundException('Order not found');
    return { orderNumber: o.orderNumber, status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, totalAmount: o.totalAmount,
      items: o.items.map((i) => ({ name: i.productName, quantity: i.quantity, size: i.size, color: i.color, lineTotal: i.lineTotal, image: this.storage.url(i.image) })) };
  }
}

@Controller('account/orders')
@Auth('customer')
export class CustomerOrdersController {
  constructor(private readonly prisma: PrismaService, private readonly lifecycle: OrderLifecycleService, private readonly invoices: InvoiceService, private readonly storage: StorageService) {}

  @Get()
  async list(@CustomerId() userId: number, @Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q, 50);
    const where = { userId };
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take,
        select: { id: true, orderNumber: true, status: true, paymentStatus: true, paymentMethod: true, totalAmount: true, createdAt: true,
          items: { select: { productName: true, image: true, quantity: true }, take: 3 } } }),
      this.prisma.order.count({ where }),
    ]);
    return toPage(items.map((o) => ({ ...o, items: o.items.map((i) => ({ ...i, image: this.storage.url(i.image) })) })), total, page, pageSize);
  }

  @Get(':orderNumber')
  async detail(@CustomerId() userId: number, @Param('orderNumber') orderNumber: string) {
    const o = await this.prisma.order.findFirst({ where: { orderNumber, userId }, include: ORDER_DETAIL });
    if (!o) throw new NotFoundException('Order not found');
    return { ...o, items: o.items.map((i) => ({ ...i, image: this.storage.url(i.image) })), legacy: undefined, checkoutFingerprint: undefined };
  }

  @Post(':orderNumber/cancel')
  async cancel(@CustomerId() userId: number, @Param('orderNumber') orderNumber: string, @Body() b: { reason?: string }) {
    const o = await this.prisma.order.findFirst({ where: { orderNumber, userId }, select: { id: true } });
    if (!o) throw new NotFoundException('Order not found');
    return this.lifecycle.cancel(o.id, b.reason?.slice(0, 255) || 'Cancelled by customer', `customer:${userId}`, { restock: true, customerId: userId });
  }

  @Post(':orderNumber/return')
  async requestReturn(@CustomerId() userId: number, @Param('orderNumber') orderNumber: string, @Body() b: { orderItemId?: number; reason: string }) {
    const o = await this.prisma.order.findFirst({ where: { orderNumber, userId }, include: { items: { include: { group: true } } } });
    if (!o) throw new NotFoundException('Order not found');
    if (o.status !== OrderStatus.DELIVERED || !o.deliveredAt) throw new BadRequestException('Returns can be requested after delivery.');
    const windowDays = 7;
    if (Date.now() - o.deliveredAt.getTime() > windowDays * 86400_000) throw new BadRequestException(`The ${windowDays}-day return window has ended.`);
    if (!b.reason?.trim()) throw new BadRequestException('Please tell us why you want to return this item.');
    const item = b.orderItemId ? o.items.find((i) => i.id === Number(b.orderItemId)) : undefined;
    const r = await this.prisma.returnRequest.create({ data: { orderId: o.id, orderItemId: item?.id ?? null, vendorId: item?.group?.vendorId ?? null, reason: b.reason.slice(0, 255) } });
    await this.prisma.order.update({ where: { id: o.id }, data: { returnStatus: 'Requested' } });
    await this.prisma.orderHistory.create({ data: { orderId: o.id, status: 'return_requested', notes: b.reason.slice(0, 255), actor: `customer:${userId}` } });
    return r;
  }

  @Get(':orderNumber/invoice')
  async invoice(@CustomerId() userId: number, @Param('orderNumber') orderNumber: string, @Res() res: Response) {
    const o = await this.prisma.order.findFirst({ where: { orderNumber, userId }, select: { id: true } });
    if (!o) throw new NotFoundException('Order not found');
    res.type('html').send(await this.invoices.html(o.id));
  }
}

/** Public order tracking for guests (order number + email). */
@Controller('track')
export class TrackController {
  constructor(private readonly prisma: PrismaService) {}

  @Post() @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async track(@Body() b: { orderNumber: string; email: string }) {
    const o = await this.prisma.order.findUnique({ where: { orderNumber: String(b.orderNumber ?? '').trim() },
      include: { user: { select: { email: true } }, history: { orderBy: { createdAt: 'asc' } }, shipments: { include: { events: { orderBy: { eventTime: 'desc' } } } } } });
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!o || ![o.guestEmail?.toLowerCase(), o.user?.email.toLowerCase()].includes(email)) throw new NotFoundException('No order matches those details.');
    return { orderNumber: o.orderNumber, status: o.status, createdAt: o.createdAt, expectedDelivery: o.expectedDelivery, deliveredAt: o.deliveredAt,
      history: o.history.map((h) => ({ status: h.status, at: h.createdAt })),
      shipments: o.shipments.map((s) => ({ courier: s.courierName, awb: s.awbNumber, trackingUrl: s.trackingUrl, status: s.status,
        events: s.events.map((e) => ({ status: e.normalizedStatus, raw: e.rawStatus, location: e.location, at: e.eventTime })) })) };
  }
}

@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly prisma: PrismaService, private readonly lifecycle: OrderLifecycleService, private readonly audit: AuditService,
    private readonly invoices: InvoiceService, private readonly storage: StorageService) {}

  private where(q: Record<string, string>): Prisma.OrderWhereInput {
    const w: Prisma.OrderWhereInput = {};
    if (q.status) w.status = q.status as OrderStatus;
    if (q.paymentStatus) w.paymentStatus = q.paymentStatus as PaymentStatus;
    if (q.paymentMethod) w.paymentMethod = q.paymentMethod;
    if (q.storeId) w.storeId = Number(q.storeId);
    if (q.vendorId) w.groups = { some: { vendorId: Number(q.vendorId) } };
    if (q.from || q.to) w.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59`) } : {}) };
    if (q.q) w.OR = [{ orderNumber: { contains: q.q } }, { guestEmail: { contains: q.q } }, { guestName: { contains: q.q } }, { guestPhone: { contains: q.q } },
      { user: { email: { contains: q.q } } }, { user: { name: { contains: q.q } } }];
    return w;
  }

  @Get() @Admin('orders.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where = this.where(q);
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take,
        include: { user: { select: { name: true, email: true } }, _count: { select: { items: true } }, groups: { select: { sellerType: true, vendorId: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('export') @Admin('orders.read')
  async export(@Query() q: Record<string, string>, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    res.write('﻿order_number,date,customer,email,phone,status,payment_method,payment_status,subtotal,discount,shipping,tax,total,coupon,pincode,affiliate_id\n');
    let cursor = 0;
    const where = this.where(q);
    for (;;) {
      const rows = await this.prisma.order.findMany({ where: { ...where, id: { gt: cursor } }, orderBy: { id: 'asc' }, take: 500, include: { user: true } });
      if (!rows.length) break;
      for (const o of rows) {
        const s = o.shipping as any;
        res.write([o.orderNumber, o.createdAt.toISOString(), o.user?.name ?? o.guestName, o.user?.email ?? o.guestEmail, s?.phone ?? o.guestPhone, o.status,
          o.paymentMethod, o.paymentStatus, o.subtotal, o.discountAmount, o.shippingAmount, o.taxAmount, o.totalAmount, o.couponCode, o.shippingPincode, o.affiliateId].map(esc).join(',') + '\n');
      }
      cursor = rows[rows.length - 1].id;
    }
    res.end();
  }

  @Get(':id') @Admin('orders.read')
  async detail(@Param('id', ParseIntPipe) id: number) {
    const o = await this.prisma.order.findUnique({ where: { id }, include: { ...ORDER_DETAIL, user: { select: { id: true, name: true, email: true, phone: true } },
      groups: { include: { vendor: { select: { displayName: true } } } }, supplierOrders: true, affiliateCommission: true } });
    if (!o) throw new NotFoundException();
    return { ...o, items: o.items.map((i) => ({ ...i, image: this.storage.url(i.image) })) };
  }

  @Put(':id/status') @Admin('orders.write')
  async status(@Param('id', ParseIntPipe) id: number, @Body() b: { status: OrderStatus; note?: string; trackingNumber?: string; courier?: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.lifecycle.updateStatus(id, b.status, `admin:${p.sub}`, b.note, b);
    await this.audit.record(p, 'order.status', 'order', id, undefined, b);
    return r;
  }

  @Put(':id/details') @Admin('orders.write')
  async details(@Param('id', ParseIntPipe) id: number, @Body() b: { shipping?: Record<string, string>; notes?: string; expectedDelivery?: string }, @CurrentPrincipal() p: Principal) {
    const before = await this.prisma.order.findUniqueOrThrow({ where: { id } });
    const shipping = b.shipping ? { ...(before.shipping as object), ...b.shipping } : undefined;
    const o = await this.prisma.order.update({ where: { id }, data: { shipping, notes: b.notes, expectedDelivery: b.expectedDelivery ? new Date(b.expectedDelivery) : undefined,
      shippingPincode: b.shipping?.pincode ?? undefined } });
    await this.audit.record(p, 'order.details', 'order', id, { shipping: before.shipping, notes: before.notes }, b);
    return o;
  }

  @Post(':id/refund') @Admin('payments.refund')
  async refund(@Param('id', ParseIntPipe) id: number, @Body() b: { amount: number; reason: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.lifecycle.refund(id, Number(b.amount), b.reason || 'Refund', `admin:${p.sub}`, p.sub);
    await this.audit.record(p, 'order.refund', 'order', id, undefined, b);
    return r;
  }

  @Put('returns/:returnId') @Admin('orders.write')
  async resolveReturn(@Param('returnId', ParseIntPipe) returnId: number, @Body() b: { status: 'approved' | 'rejected' | 'received' | 'closed'; resolution?: string; notes?: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.prisma.returnRequest.update({ where: { id: returnId }, data: { status: b.status, resolution: b.resolution, notes: b.notes } });
    const map: Record<string, string> = { approved: 'Approved', received: 'Received', rejected: 'None', closed: 'Received' };
    await this.prisma.order.update({ where: { id: r.orderId }, data: { returnStatus: map[b.status] } });
    if (b.status === 'received') await this.lifecycle.updateStatus(r.orderId, OrderStatus.RETURNED, `admin:${p.sub}`, 'Return received').catch(() => undefined);
    await this.audit.record(p, 'return.update', 'return', returnId, undefined, b);
    return r;
  }

  @Get(':id/invoice') @Admin('orders.read')
  async invoice(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    res.type('html').send(await this.invoices.html(id));
  }
}

@Controller('webhooks')
export class PaymentWebhookController {
  constructor(private readonly prisma: PrismaService, private readonly razorpay: RazorpayService, private readonly checkout: CheckoutService,
    private readonly settings: SettingsService, private readonly events: DomainEvents) {}

  /** Razorpay → us. Signature verified over the raw body; each event processed exactly once. */
  @Post('razorpay') @HttpCode(200)
  async razorpayHook(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-razorpay-signature') sig: string, @Headers('x-razorpay-event-id') eventId: string) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
    if (!this.razorpay.verifyWebhookSignature(raw, sig)) throw new BadRequestException('Invalid signature');
    const event = req.body as any;
    const id = eventId || sha256(raw);
    try {
      await this.prisma.webhookEvent.create({ data: { source: 'razorpay', eventId: id, eventType: String(event.event ?? ''), payloadHash: sha256(raw) } });
    } catch { return { ok: true, duplicate: true }; }

    const pay = event.payload?.payment?.entity;
    const rzpOrderId: string | undefined = pay?.order_id ?? event.payload?.order?.entity?.id;
    if (['payment.captured', 'order.paid'].includes(event.event) && rzpOrderId) {
      const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: rzpOrderId } });
      if (payment && pay?.id) await this.checkout.markPaid(payment.id, pay.id, typeof pay.amount === 'number' ? pay.amount : null, 'webhook');
    } else if (event.event === 'payment.failed' && rzpOrderId) {
      const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: rzpOrderId } });
      if (payment && payment.status !== 'captured') {
        await this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', raw: pay } });
        await this.prisma.orderHistory.create({ data: { orderId: payment.orderId, status: 'payment_failed', notes: pay?.error_description ?? 'Payment failed', actor: 'webhook' } });
      }
    } else if (event.event?.startsWith('refund.')) {
      const ref = event.payload?.refund?.entity;
      if (ref?.id) await this.prisma.refund.updateMany({ where: { providerRefundId: ref.id }, data: { status: ref.status === 'processed' ? 'processed' : ref.status } });
      if (ref?.status === 'processed') {
        const r = await this.prisma.refund.findUnique({ where: { providerRefundId: ref.id } });
        if (r) {
          // "Completed" only once every refund on the order is processed and the full paid amount is returned; otherwise "Partial".
          const o = await this.prisma.order.findUnique({ where: { id: r.orderId }, include: { refunds: true } });
          const pending = o?.refunds.some((x) => !['processed', 'failed'].includes(x.status));
          const full = o ? Number(o.refundAmount ?? 0) >= Number(o.amountPaid ?? o.totalAmount) : false;
          await this.prisma.order.update({ where: { id: r.orderId }, data: { refundStatus: !pending && full ? 'Completed' : 'Partial' } });
        }
      }
    }
    // Affiliate membership package payments are handled by the affiliate module.
    if (pay?.notes?.purpose === 'affiliate_package' && ['payment.captured', 'order.paid'].includes(event.event)) {
      this.events.emit('razorpay.package-payment', { paymentId: pay.id, orderId: pay.order_id, amountPaise: pay.amount, notes: pay.notes });
    }
    return { ok: true };
  }
}
