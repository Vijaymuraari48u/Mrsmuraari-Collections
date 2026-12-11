import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { DomainEvents } from '../../common/events';
import { MailService } from '../../common/infra/mail.service';
import { RealtimeGateway } from '../../common/infra/realtime.gateway';
import { SettingsService } from '../../common/settings.service';
import { env } from '../../config/env';
import { toNum } from '../../common/money';

const TZ = 'Asia/Kolkata';
const STATUS_WORDS: Record<string, string> = {
  CONFIRMED: 'confirmed', PROCESSING: 'processing', SHIPPED: 'shipped', OUT_FOR_DELIVERY: 'out for delivery', DELIVERED: 'delivered',
  CANCELLED: 'cancelled', RETURNED: 'returned', REFUNDED: 'refunded',
};

/**
 * Listens to domain events and fans them out to customer/admin emails,
 * in-app notifications, Socket.IO pushes and admin voice announcements.
 * Replaces the legacy cron-polled VoiceAnnouncementService and the
 * email calls scattered through controllers.
 */
@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly log = new Logger('Notifications');
  constructor(
    private readonly prisma: PrismaService, private readonly events: DomainEvents, private readonly mail: MailService,
    private readonly realtime: RealtimeGateway, private readonly settings: SettingsService,
  ) {}

  onModuleInit() {
    this.events.on('order.placed', (e) => this.onOrderPlaced(e.orderId));
    this.events.on('order.confirmed', (e) => this.onOrderConfirmed(e.orderId));
    this.events.on('payment.captured', (e) => this.voiceForOrder(e.orderId, `payment_paid:${e.orderId}`, 'payments', 'payment_successful', 1,
      (n) => `Payment successful for order number ${n}. Amount ${Math.round(e.amount)} rupees.`));
    this.events.on('order.status', (e) => this.onStatus(e.orderId, e.to));
    this.events.on('order.cancelled', (e) => this.onStatus(e.orderId, 'CANCELLED', e.reason));
    this.events.on('refund.processed', (e) => this.onRefund(e.orderId, e.amount));
    this.events.on('shipment.update', (e) => this.onShipment(e.orderId, e.status, e.awb));
    this.events.on('stock.low', (e) => this.onLowStock(e));
    this.events.on('affiliate.commission', (e) => this.onAffiliateCommission(e));
    this.events.on('vendor.sale', (e) => this.realtime.toVendor(e.vendorId, 'vendor.sale', e));
    this.events.on('supplier.update', (e) => this.notifyAdmins('supplier.update', 'Supplier update', e.message, { supplierId: e.supplierId }));
    this.events.on('affiliate.registered', (e) => this.voice({ eventKey: `aff_reg:${e.affiliateId}`, category: 'affiliates', eventType: 'affiliate_registered', priority: 2,
      affiliateId: e.affiliateId, messageText: 'A new affiliate has registered and is awaiting approval.' }));
    this.events.on('vendor.registered', (e) => this.voice({ eventKey: `vendor_reg:${e.vendorId}`, category: 'vendors', eventType: 'vendor_registered', priority: 2,
      vendorId: e.vendorId, messageText: 'A new vendor has applied to sell on the marketplace.' }));
  }

  // ───────── voice announcements ─────────
  async voiceSettings() {
    const s = (k: string, d: string) => this.settings.get(`voice_ann_${k}`, d);
    return {
      enabled: (await s('enabled', '1')) === '1', language: await s('language', 'en'), engine: await s('engine', 'browser'), gender: await s('gender', 'female'),
      volume: Number(await s('volume', '1.0')), rate: Number(await s('rate', '1.0')), quietStart: (await s('quiet_start', '')) ?? '', quietEnd: (await s('quiet_end', '')) ?? '',
      desktopNotify: (await s('desktop_notify', '0')) === '1',
    };
  }

  async isQuietHours(nowHm?: string) {
    const { quietStart: start, quietEnd: end } = await this.voiceSettings();
    if (!start || !end) return false;
    const now = nowHm ?? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    return start <= end ? now >= start && now < end : now >= start || now < end;
  }

  /** Idempotent by eventKey (legacy enqueueUnique). Pushed live to admin dashboards unless quiet hours. */
  async voice(d: { eventKey: string; category: string; eventType: string; priority: number; messageText: string; orderId?: number; affiliateId?: number; vendorId?: number; productId?: number; trackingId?: string | null }) {
    const cfg = await this.voiceSettings();
    if (!cfg.enabled) return;
    try {
      const row = await this.prisma.voiceAnnouncement.create({ data: { ...d, trackingId: d.trackingId ?? null } });
      if (!(await this.isQuietHours())) this.realtime.toAdmins('voice.announcement', { id: row.id.toString(), category: row.category, eventType: row.eventType, priority: row.priority, text: row.messageText });
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') this.log.warn(`voice enqueue failed: ${(e as Error).message}`);
    }
  }

  private async voiceForOrder(orderId: number, key: string, category: string, type: string, priority: number, text: (orderNumber: string) => string) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, select: { orderNumber: true } });
    if (o) await this.voice({ eventKey: key, category, eventType: type, priority, orderId, messageText: text(o.orderNumber) });
  }

  // ───────── notifications ─────────
  async notify(audience: 'admin' | 'vendor' | 'affiliate' | 'customer', audienceId: number | null, type: string, title: string, body: string, data?: Record<string, unknown>) {
    await this.prisma.notification.create({ data: { audience, audienceId, type, title, body, data: data as Prisma.InputJsonValue } }).catch(() => undefined);
    const payload = { type, title, body, data };
    if (audience === 'admin') this.realtime.toAdmins('notification', payload);
    else if (audience === 'vendor' && audienceId) this.realtime.toVendor(audienceId, 'notification', payload);
    else if (audience === 'affiliate' && audienceId) this.realtime.toAffiliate(audienceId, 'notification', payload);
    else if (audience === 'customer' && audienceId) this.realtime.toCustomer(audienceId, 'notification', payload);
  }

  private notifyAdmins(type: string, title: string, body: string, data?: Record<string, unknown>) { return this.notify('admin', null, type, title, body, data); }

  private async orderWithContact(orderId: number) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { name: true, email: true } } } });
    if (!o) return null;
    const ship = (o.shipping ?? {}) as Record<string, string>;
    return { o, email: o.user?.email ?? o.guestEmail ?? null, name: o.user?.name ?? ship.name ?? 'Customer' };
  }

  private itemsTable(items: Array<{ productName: string; size: string | null; color: string | null; quantity: number; lineTotal: Prisma.Decimal }>) {
    const e = this.mail.escape;
    return `<table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px">${items.map((i) =>
      `<tr style="border-bottom:1px solid #eee"><td>${e(i.productName)}${i.size || i.color ? `<br><small>${e([i.size, i.color].filter(Boolean).join(' / '))}</small>` : ''}</td>`
      + `<td align="center">× ${i.quantity}</td><td align="right">₹${toNum(i.lineTotal).toFixed(2)}</td></tr>`).join('')}</table>`;
  }

  private async onOrderPlaced(orderId: number) {
    const c = await this.orderWithContact(orderId);
    if (!c) return;
    const { o } = c;
    await this.voice({ eventKey: `order_new:${o.id}`, category: 'orders', eventType: 'new_order', priority: 1, orderId: o.id,
      messageText: `New order received. Order number ${o.orderNumber}. Order value ${Math.round(toNum(o.totalAmount))} rupees. Payment method: ${o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Online payment'}.` });
    await this.notifyAdmins('order.new', `New order ${o.orderNumber}`, `₹${toNum(o.totalAmount).toFixed(2)} · ${o.paymentMethod.toUpperCase()}`, { orderId: o.id });
    const adminTo = await this.settings.get('admin_notification_email');
    if (adminTo) await this.mail.send({ to: adminTo, subject: `New order ${o.orderNumber} — ₹${toNum(o.totalAmount).toFixed(2)}`,
      html: this.mail.layout(`New order ${o.orderNumber}`, `<p>Customer: ${this.mail.escape(c.name)}</p>${this.itemsTable(o.items)}<p><b>Total: ₹${toNum(o.totalAmount).toFixed(2)}</b> (${o.paymentMethod.toUpperCase()})</p>`) });
  }

  private async onOrderConfirmed(orderId: number) {
    const c = await this.orderWithContact(orderId);
    if (!c?.email) return;
    const { o } = c;
    const e = this.mail.escape;
    await this.mail.send({ to: c.email, subject: `Your order ${o.orderNumber} is confirmed`, html: this.mail.layout('Thank you for your order!',
      `<p>Hi ${e(c.name)},</p><p>We have received your order <b>${e(o.orderNumber)}</b> and it is being prepared.</p>${this.itemsTable(o.items)}`
      + `<p>Subtotal: ₹${toNum(o.subtotal).toFixed(2)}<br>Shipping: ₹${toNum(o.shippingAmount).toFixed(2)}<br>Discount: −₹${toNum(o.discountAmount).toFixed(2)}<br><b>Total: ₹${toNum(o.totalAmount).toFixed(2)}</b></p>`
      + `<p><a href="${env.webUrl}/account/orders/${encodeURIComponent(o.orderNumber)}">View your order</a></p>`) });
    if (o.userId) await this.notify('customer', o.userId, 'order.confirmed', 'Order confirmed', `Order ${o.orderNumber} is confirmed.`, { orderNumber: o.orderNumber });
  }

  private async onStatus(orderId: number, status: string, reason?: string) {
    const c = await this.orderWithContact(orderId);
    if (!c) return;
    const { o } = c;
    const word = STATUS_WORDS[status] ?? status.toLowerCase();
    if (status === 'DELIVERED') {
      await this.voice({ eventKey: `ship_delivered:${o.id}`, category: 'delivery', eventType: 'successfully_delivered', priority: 1, orderId: o.id,
        messageText: `Order number ${o.orderNumber} has been successfully delivered. Delivery date: ${new Date().toLocaleDateString('en-IN', { timeZone: TZ })}.` });
    } else {
      await this.voice({ eventKey: `order_status:${o.id}:${status}`, category: 'orders', eventType: `order_${status.toLowerCase()}`, priority: 1, orderId: o.id,
        messageText: `Order number ${o.orderNumber} status updated to ${word}.` });
    }
    if (o.userId) await this.notify('customer', o.userId, 'order.status', `Order ${word}`, `Order ${o.orderNumber} is ${word}.`, { orderNumber: o.orderNumber, status });
    if (!c.email || !['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED'].includes(status)) return;
    const e = this.mail.escape;
    await this.mail.send({ to: c.email, subject: `Order ${o.orderNumber} ${word}`, html: this.mail.layout(`Your order is ${word}`,
      `<p>Hi ${e(c.name)},</p><p>Your order <b>${e(o.orderNumber)}</b> is now <b>${e(word)}</b>.${reason ? ` Reason: ${e(reason)}` : ''}</p>`
      + `<p><a href="${env.webUrl}/account/orders/${encodeURIComponent(o.orderNumber)}">Track your order</a></p>`) });
  }

  private async onRefund(orderId: number, amount: number) {
    const c = await this.orderWithContact(orderId);
    if (!c) return;
    await this.notifyAdmins('refund', `Refund ${c.o.orderNumber}`, `₹${amount.toFixed(2)} refunded.`, { orderId });
    if (c.email) await this.mail.send({ to: c.email, subject: `Refund processed for ${c.o.orderNumber}`, html: this.mail.layout('Refund processed',
      `<p>Hi ${this.mail.escape(c.name)},</p><p>A refund of <b>₹${amount.toFixed(2)}</b> for order ${this.mail.escape(c.o.orderNumber)} has been processed. It may take 5–7 working days to reflect in your account.</p>`) });
  }

  private async onShipment(orderId: number, status: string, awb: string | null) {
    if (/ship|dispatch|transit|picked/i.test(status) && awb) {
      await this.voiceForOrder(orderId, `ship_dispatched:${orderId}:${awb}`, 'shipping', 'order_dispatched', 2,
        (n) => `Order number ${n} has been dispatched. Tracking number is ${awb}. Dispatch date: ${new Date().toLocaleDateString('en-IN', { timeZone: TZ })}.`);
    }
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, select: { userId: true, orderNumber: true } });
    if (o?.userId) this.realtime.toCustomer(o.userId, 'shipment.update', { orderNumber: o.orderNumber, status, awb });
  }

  private async onLowStock(e: { offerId: number; productId: number; name: string; available: number }) {
    const out = e.available <= 0;
    const day = new Date().toISOString().slice(0, 10);
    await this.voice({ eventKey: `${out ? 'oos' : 'low'}:${e.productId}:${e.offerId}:${day}`, category: 'inventory', eventType: out ? 'out_of_stock' : 'low_stock', priority: out ? 1 : 2,
      productId: e.productId, messageText: out ? `Inventory alert. Product ${e.name} (ID ${e.productId}) is now out of stock.`
        : `Low stock alert. Product ${e.name} (ID ${e.productId}) has only ${e.available} unit(s) remaining.` });
    await this.notifyAdmins('stock.low', out ? 'Out of stock' : 'Low stock', `${e.name}: ${e.available} left`, e);
    const offer = await this.prisma.offer.findUnique({ where: { id: e.offerId }, select: { vendorId: true } });
    if (offer?.vendorId) await this.notify('vendor', offer.vendorId, 'stock.low', out ? 'Out of stock' : 'Low stock', `${e.name}: ${e.available} left`, e);
  }

  private async onAffiliateCommission(e: { affiliateId: number; orderId: number | null; amount: number; status: string }) {
    this.realtime.toAffiliate(e.affiliateId, 'affiliate.commission', e);
    if (e.status !== 'pending' || !e.orderId) return;
    const [a, o] = await Promise.all([
      this.prisma.affiliate.findUnique({ where: { id: e.affiliateId }, select: { couponCode: true } }),
      this.prisma.order.findUnique({ where: { id: e.orderId }, select: { orderNumber: true, subtotal: true } }),
    ]);
    if (!o) return;
    await this.voice({ eventKey: `aff_sale:${e.orderId}:${e.affiliateId}`, category: 'affiliates', eventType: 'affiliate_referral_sale', priority: 1, orderId: e.orderId, affiliateId: e.affiliateId,
      messageText: `New affiliate sale generated. Referral code ${a?.couponCode ?? 'unknown'}. Sale value ${Math.round(toNum(o.subtotal))} rupees. Commission generated: ${Math.round(e.amount)} rupees.` });
  }
}
