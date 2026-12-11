import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { DomainEvents } from '../../common/events';
import { InventoryService } from '../catalog/inventory.service';
import { CatalogService } from '../catalog/catalog.service';
import { RazorpayService } from './razorpay.service';
import { D, round2, toPaise } from '../../common/money';

/** Allowed manual transitions. Anything else must go through a dedicated action (cancel, refund, return). */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'PACKED', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['PACKED', 'SHIPPED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: ['REFUNDED'],
  REFUNDED: [],
};

const CUSTOMER_CANCELLABLE: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PROCESSING'];

@Injectable()
export class OrderLifecycleService {
  constructor(private readonly prisma: PrismaService, private readonly events: DomainEvents, private readonly inventory: InventoryService,
    private readonly catalog: CatalogService, private readonly razorpay: RazorpayService) {}

  /** PENDING → CONFIRMED. Records coupon usage and fires downstream events (commissions, supplier forwarding, voice, email). */
  async confirm(orderId: number, note: string): Promise<void> {
    const updated = await this.prisma.order.updateMany({ where: { id: orderId, status: OrderStatus.PENDING }, data: { status: OrderStatus.CONFIRMED } });
    if (updated.count === 0) return; // already confirmed / cancelled — idempotent
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    await this.prisma.orderHistory.create({ data: { orderId, status: 'confirmed', notes: note, actor: 'system' } });
    await this.prisma.orderGroup.updateMany({ where: { orderId }, data: { status: OrderStatus.CONFIRMED } });
    if (order.couponCode) {
      const coupon = await this.prisma.coupon.findUnique({ where: { code: order.couponCode } });
      if (coupon) {
        await this.prisma.coupon.update({ where: { id: coupon.id }, data: { usageCount: { increment: 1 } } });
        await this.prisma.couponUsage.create({ data: { couponId: coupon.id, userId: order.userId, orderId, discountAmount: order.discountAmount, orderTotal: order.totalAmount } });
      }
    }
    for (const pid of new Set(order.items.map((i) => i.productId).filter((x): x is number => !!x))) await this.catalog.refreshProduct(pid);
    this.events.emit('order.confirmed', { orderId });
  }

  async updateStatus(orderId: number, to: OrderStatus, actor: string, note?: string, extra?: { trackingNumber?: string; courier?: string }) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === to) return order;
    if (to === OrderStatus.CANCELLED) return this.cancel(orderId, note || 'Cancelled by admin', actor, { restock: true });
    if (!TRANSITIONS[order.status].includes(to)) throw new BadRequestException(`Cannot move an order from ${order.status} to ${to}.`);
    const data: Record<string, unknown> = { status: to };
    if (to === OrderStatus.DELIVERED) {
      data.deliveredAt = new Date();
      if (order.paymentMethod === 'cod' && order.paymentStatus !== PaymentStatus.PAID) { data.paymentStatus = PaymentStatus.PAID; data.amountPaid = order.totalAmount; }
    }
    if (to === OrderStatus.RETURNED) data.returnStatus = 'Received';
    const res = await this.prisma.order.updateMany({ where: { id: orderId, status: order.status }, data });
    if (res.count === 0) throw new BadRequestException('Order was updated by someone else. Refresh and try again.');
    await this.prisma.orderGroup.updateMany({ where: { orderId, status: { notIn: [OrderStatus.CANCELLED] } }, data: { status: to } });
    await this.prisma.orderHistory.create({ data: { orderId, status: to.toLowerCase(), actor,
      notes: [note, extra?.courier && `Courier: ${extra.courier}`, extra?.trackingNumber && `AWB: ${extra.trackingNumber}`].filter(Boolean).join(' | ') || null } });
    if (to === OrderStatus.RETURNED) await this.restock(orderId, 'return');
    this.events.emit('order.status', { orderId, from: order.status, to });
    if (to === OrderStatus.DELIVERED) {
      await this.createReviewReminders(orderId);
      this.events.emit('order.delivered', { orderId });
    }
    return this.prisma.order.findUnique({ where: { id: orderId } });
  }

  async cancel(orderId: number, reason: string, actor: string, opts: { restock?: boolean; silent?: boolean; customerId?: number } = {}) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { payments: true } });
    if (!order) throw new NotFoundException('Order not found');
    if (opts.customerId !== undefined && order.userId !== opts.customerId) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED) return order;
    const allowed = opts.customerId !== undefined ? CUSTOMER_CANCELLABLE : (['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'] as OrderStatus[]);
    if (!allowed.includes(order.status)) throw new BadRequestException('This order can no longer be cancelled.');
    const res = await this.prisma.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: OrderStatus.CANCELLED, cancelledAt: new Date() } });
    if (res.count === 0) throw new BadRequestException('Order was just updated. Please refresh.');
    await this.prisma.orderGroup.updateMany({ where: { orderId }, data: { status: OrderStatus.CANCELLED } });
    await this.prisma.orderHistory.create({ data: { orderId, status: 'cancelled', notes: reason, actor } });
    if (opts.restock !== false) await this.restock(orderId, 'cancel');
    // Paid online orders are refunded automatically to the original payment method.
    const captured = order.payments.find((p) => p.status === 'captured');
    if (captured && order.paymentStatus === PaymentStatus.PAID) {
      await this.refund(orderId, order.totalAmount.toNumber(), `Order cancelled: ${reason}`, actor).catch(async (e) => {
        await this.prisma.orderHistory.create({ data: { orderId, status: 'refund_failed', notes: (e as Error).message, actor: 'system' } });
      });
    }
    if (!opts.silent) this.events.emit('order.cancelled', { orderId, reason });
    else this.events.emit('order.status', { orderId, from: order.status, to: OrderStatus.CANCELLED });
    return this.prisma.order.findUnique({ where: { id: orderId } });
  }

  private async restock(orderId: number, reason: string) {
    const items = await this.prisma.orderItem.findMany({ where: { orderId, offerId: { not: null } } });
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { orderNumber: true } });
    await this.prisma.$transaction(async (tx) => {
      for (const it of items) await this.inventory.increment(tx, it.offerId!, it.quantity, reason, `order:${order.orderNumber}`);
    });
    for (const pid of new Set(items.map((i) => i.productId).filter((x): x is number => !!x))) await this.catalog.refreshProduct(pid);
  }

  /** Full or partial refund. Online payments are refunded through Razorpay; COD refunds are recorded for manual payout. */
  async refund(orderId: number, amount: number, reason: string, actor: string, createdById?: number) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: true, refunds: true } });
    const refunded = order.refunds.filter((r) => r.status !== 'failed').reduce((s, r) => s.add(r.amount), D(0));
    const paid = D(order.amountPaid ?? (order.paymentStatus === PaymentStatus.PAID ? order.totalAmount : 0));
    const amt = round2(amount);
    if (amt.lessThanOrEqualTo(0)) throw new BadRequestException('Refund amount must be positive.');
    if (refunded.add(amt).greaterThan(paid)) throw new BadRequestException(`Refund exceeds amount paid (₹${paid.sub(refunded).toFixed(2)} refundable).`);
    const payment = order.payments.find((p) => p.status === 'captured' && p.providerPaymentId);
    const refund = await this.prisma.refund.create({ data: { orderId, paymentId: payment?.id ?? null, amount: amt, reason, createdById: createdById ?? null,
      method: payment ? 'original' : 'manual', status: payment ? 'initiated' : 'pending_manual' } });
    if (payment) {
      try {
        const r = await this.razorpay.refund(payment.providerPaymentId!, toPaise(amt), { order: order.orderNumber, refund_id: String(refund.id) });
        await this.prisma.refund.update({ where: { id: refund.id }, data: { providerRefundId: r.id, status: r.status === 'processed' ? 'processed' : 'initiated' } });
      } catch (e) {
        await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'failed' } });
        throw e;
      }
    }
    const total = refunded.add(amt);
    await this.prisma.order.update({ where: { id: orderId }, data: {
      refundAmount: total, refundStatus: payment ? 'Initiated' : 'Initiated',
      paymentStatus: total.greaterThanOrEqualTo(paid) ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
      ...(order.status === OrderStatus.RETURNED && total.greaterThanOrEqualTo(paid) ? { status: OrderStatus.REFUNDED } : {}),
    } });
    await this.prisma.orderHistory.create({ data: { orderId, status: 'refund', notes: `Refund ₹${amt.toFixed(2)} — ${reason}`, actor } });
    this.events.emit('refund.processed', { orderId, amount: amt.toNumber() });
    return refund;
  }

  private async createReviewReminders(orderId: number) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    if (!order.userId) return;
    for (const it of order.items) {
      if (!it.productId) continue;
      await this.prisma.reviewReminder.upsert({ where: { orderItemId: it.id }, update: {},
        create: { userId: order.userId, orderItemId: it.id, productId: it.productId, deliveryDate: new Date() } });
    }
  }
}
