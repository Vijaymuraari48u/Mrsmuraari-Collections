import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { DomainEvents } from '../../common/events';
import { JobsService } from '../../common/infra/jobs.service';
import { MailService } from '../../common/infra/mail.service';
import { RazorpayService } from '../orders/razorpay.service';
import { D, round2, toPaise } from '../../common/money';
import { hashPassword, passwordPolicyError } from '../../common/password';
import { normaliseCode } from '../../common/util';
import { env } from '../../config/env';

/** Default tiers (legacy Config/Packages.php). Stored in affiliate_packages and editable by admins. */
export const DEFAULT_PACKAGES = [
  { key: 'free', name: 'Free', pct: 5, price: 0, tag: 'Start earning today' },
  { key: 'bronze', name: 'Bronze', pct: 6, price: 199, tag: 'A small boost on every order' },
  { key: 'gold', name: 'Gold', pct: 7, price: 299, tag: 'For steady creators' },
  { key: 'platinum', name: 'Platinum', pct: 8, price: 399, tag: 'For growing audiences' },
  { key: 'diamond', name: 'Diamond', pct: 9, price: 499, tag: 'For top performers' },
  { key: 'crown', name: 'Crown', pct: 10, price: 599, tag: 'The highest rate we offer' },
];

const COUNTED = ['pending', 'verified'];
const LOST = ['returned', 'cancelled', 'rejected'];

/**
 * Affiliate programme. Affiliate commissions are kept completely separate
 * from vendor commissions (different tables, different ledgers).
 */
@Injectable()
export class AffiliatesService implements OnModuleInit {
  private readonly log = new Logger('Affiliates');

  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly events: DomainEvents,
    private readonly jobs: JobsService, private readonly mail: MailService, private readonly razorpay: RazorpayService) {}

  onModuleInit(): void {
    this.events.on('order.confirmed', ({ orderId }) => this.recordCommission(orderId));
    this.events.on('order.delivered', ({ orderId }) => this.onDelivered(orderId));
    this.events.on('order.cancelled', ({ orderId }) => this.onLost(orderId, 'cancelled'));
    this.events.on('order.status', ({ orderId, to }) => (to === 'RETURNED' || to === 'REFUNDED' ? this.onLost(orderId, 'returned') : to === 'CANCELLED' ? this.onLost(orderId, 'cancelled') : undefined));
    this.events.on('razorpay.package-payment', (p) => this.onPackagePaid(p.orderId, p.paymentId, p.amountPaise));
    this.jobs.register('affiliates.release-wallet', () => this.releaseWallet());
    void this.jobs.repeat('affiliates.release-wallet', 60 * 60_000);
  }

  // ─────────── Configuration ───────────

  async packages() {
    const rows = await this.prisma.affiliatePackage.findMany({ orderBy: { sortOrder: 'asc' } });
    return rows.length ? rows.map((r) => ({ key: r.key, name: r.name, pct: r.pct.toNumber(), price: r.price.toNumber(), tag: r.tag })) : DEFAULT_PACKAGES;
  }

  async rateFor(a: { packageKey: string; customPct: Prisma.Decimal | null }): Promise<number> {
    if (a.customPct !== null && a.customPct !== undefined) return a.customPct.toNumber();
    return (await this.packages()).find((p) => p.key === a.packageKey)?.pct ?? 5;
  }

  async config() {
    return {
      discountPct: await this.settings.num('affiliate.discount_pct', 5),
      verificationDays: await this.settings.num('affiliate.verification_days', 0),
      commissionBase: ((await this.settings.get('affiliate.commission_base', 'order')) === 'paid' ? 'paid' : 'order') as 'order' | 'paid',
      minWithdrawal: await this.settings.num('affiliate.min_withdrawal', 100),
      enabled: await this.settings.bool('affiliate_enabled', true),
    };
  }

  // ─────────── Registration & profile ───────────

  async apply(input: { name: string; email: string; phone?: string; password: string; socialLink?: string; couponCode?: string }) {
    const email = String(input.email ?? '').trim().toLowerCase();
    if (!input.name?.trim()) throw new BadRequestException('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Please enter a valid email address.');
    const pe = passwordPolicyError(input.password);
    if (pe) throw new BadRequestException(pe);
    if (await this.prisma.affiliate.findUnique({ where: { email } })) throw new BadRequestException('You have already applied with this email. Please sign in.');
    let code = normaliseCode(input.couponCode);
    if (code && (!/^[A-Z0-9]{4,20}$/.test(code) || (await this.codeTaken(code)))) throw new BadRequestException('That coupon code is not available. Try another.');
    if (!code) code = await this.generateCode(input.name);
    const [firstName, ...rest] = input.name.trim().split(/\s+/);
    const a = await this.prisma.affiliate.create({ data: { name: input.name.trim(), firstName, lastName: rest.join(' ') || null, email, phone: input.phone?.trim() || null,
      socialLink: input.socialLink?.trim() || null, passwordHash: await hashPassword(input.password), couponCode: code, status: 'pending', packageKey: 'free' } });
    this.events.emit('affiliate.registered', { affiliateId: a.id });
    return { id: a.id, status: a.status, couponCode: a.couponCode };
  }

  private async codeTaken(code: string, exceptAffiliateId?: number) {
    const c = await this.prisma.coupon.findUnique({ where: { code } });
    if (c && c.affiliateId !== exceptAffiliateId) return true;
    const a = await this.prisma.affiliate.findUnique({ where: { couponCode: code } });
    return !!a && a.id !== exceptAffiliateId;
  }

  private async generateCode(name: string) {
    const base = normaliseCode(name).replace(/[^A-Z]/g, '').slice(0, 8) || 'MM';
    for (let i = 0; i < 20; i++) {
      const code = `${base}${Math.floor(10 + Math.random() * 990)}`;
      if (!(await this.codeTaken(code))) return code;
    }
    return `MM${Date.now().toString(36).toUpperCase()}`;
  }

  /** Keep the affiliate's store coupon in sync (legacy StoreSync::coupon). */
  async syncCoupon(affiliateId: number) {
    const a = await this.prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
    if (!a.couponCode) return null;
    const cfg = await this.config();
    const data = { campaignName: `Affiliate: ${a.name}`, internalDescription: `affi-managed:${a.id}`, type: 'percent', amount: cfg.discountPct,
      applicabilityType: 'entire_store', eligibilityType: 'everyone', perUserLimit: null, isActive: a.status === 'approved', affiliateId: a.id };
    const existing = await this.prisma.coupon.findFirst({ where: { affiliateId: a.id } });
    if (existing) return this.prisma.coupon.update({ where: { id: existing.id }, data: { ...data, code: a.couponCode } });
    if (await this.prisma.coupon.findUnique({ where: { code: a.couponCode } })) throw new BadRequestException(`The store already has a different coupon called ${a.couponCode}.`);
    return this.prisma.coupon.create({ data: { ...data, code: a.couponCode } });
  }

  async setStatus(affiliateId: number, status: 'approved' | 'suspended' | 'pending' | 'rejected') {
    const a = await this.prisma.affiliate.update({ where: { id: affiliateId }, data: { status } });
    await this.syncCoupon(affiliateId);
    if (status === 'approved') {
      await this.mail.send({ to: a.email, subject: 'Your affiliate account is approved', html: this.mail.layout('Welcome aboard!',
        `<p>Hi ${this.mail.escape(a.name)}, your affiliate account is approved.</p><p>Your coupon code: <b>${this.mail.escape(a.couponCode ?? '')}</b></p>
         <p>Share your link: <a href="${env.webUrl}/?ref=${a.couponCode}">${env.webUrl}/?ref=${a.couponCode}</a></p>`) });
    }
    return a;
  }

  // ─────────── Commission engine ───────────

  /** Create the commission row when an attributed order is confirmed (idempotent per order). */
  async recordCommission(orderId: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: true } });
    if (!order?.affiliateId || !(await this.config()).enabled) return;
    if (await this.prisma.affiliateCommission.findUnique({ where: { orderId } })) return;
    const affiliate = await this.prisma.affiliate.findUnique({ where: { id: order.affiliateId } });
    if (!affiliate || affiliate.status !== 'approved') return;
    const cfg = await this.config();
    const subtotal = D(order.subtotal);
    const discount = Prisma.Decimal.min(subtotal, Prisma.Decimal.max(0, D(order.discountAmount)));
    const base = cfg.commissionBase === 'paid' ? round2(subtotal.sub(discount)) : round2(subtotal);
    const pct = await this.rateFor(affiliate);
    const amount = round2(base.mul(pct).div(100));
    const shipping = order.shipping as Record<string, string>;
    const c = await this.prisma.affiliateCommission.create({ data: {
      affiliateId: affiliate.id, orderId: order.id, orderRef: order.orderNumber, invoiceNumber: order.orderNumber,
      customerName: order.user?.name ?? order.guestName ?? shipping?.name ?? null, couponCode: order.affiliateCouponCode,
      originalValue: subtotal, discountPct: subtotal.greaterThan(0) ? round2(discount.div(subtotal).mul(100)) : 0, discountAmount: discount,
      eligibleValue: round2(subtotal.sub(discount)), shippingAmount: order.shippingAmount, taxAmount: order.taxAmount, grandTotal: order.totalAmount,
      commissionPct: pct, commissionBase: cfg.commissionBase, commissionAmount: amount, status: 'pending', paymentStatus: order.paymentStatus,
      storeStatus: order.status, orderDate: order.createdAt, source: 'store',
      lines: order.items.map((i) => ({ name: i.productName, size: i.size, color: i.color, quantity: i.quantity, price: i.unitPrice.toNumber(), image: i.image })) as Prisma.InputJsonValue,
    } });
    // Remember the referrer on the customer for future orders (legacy users.aff_id).
    if (order.userId && !order.user?.affiliateId) await this.prisma.user.update({ where: { id: order.userId }, data: { affiliateId: affiliate.id } });
    this.events.emit('affiliate.commission', { affiliateId: affiliate.id, orderId, amount: amount.toNumber(), status: 'pending' });
    return c;
  }

  private async onDelivered(orderId: number) {
    const c = await this.prisma.affiliateCommission.findUnique({ where: { orderId } });
    if (!c || c.status !== 'pending') return;
    await this.prisma.affiliateCommission.update({ where: { id: c.id }, data: { status: 'verified', deliveredOn: new Date(), storeStatus: OrderStatus.DELIVERED } });
    this.events.emit('affiliate.commission', { affiliateId: c.affiliateId, orderId, amount: c.commissionAmount.toNumber(), status: 'verified' });
    await this.releaseWallet(c.affiliateId);
  }

  /** Returned / cancelled orders lose their commission; already-credited money is reversed in the ledger. */
  private async onLost(orderId: number, status: 'returned' | 'cancelled') {
    const c = await this.prisma.affiliateCommission.findUnique({ where: { orderId } });
    if (!c || LOST.includes(c.status)) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.affiliateCommission.update({ where: { id: c.id }, data: { status, storeStatus: status.toUpperCase() } });
      if (c.creditedAt && c.commissionAmount.greaterThan(0)) {
        await tx.walletEntry.create({ data: { affiliateId: c.affiliateId, type: 'debit', kind: 'reversal', amount: c.commissionAmount, commissionId: c.id,
          note: `Order ${c.orderRef} ${status}` } }).catch(() => undefined); // unique(commissionId, kind) → only once
      }
    });
    this.events.emit('affiliate.commission', { affiliateId: c.affiliateId, orderId, amount: c.commissionAmount.toNumber(), status });
  }

  /** Credit verified commissions whose return window has passed (legacy Wallet::release). */
  async releaseWallet(affiliateId?: number): Promise<number> {
    const days = (await this.config()).verificationDays;
    const cutoff = new Date(Date.now() - days * 86400_000);
    const due = await this.prisma.affiliateCommission.findMany({ where: { status: 'verified', creditedAt: null, ...(affiliateId ? { affiliateId } : {}),
      OR: [{ deliveredOn: { lte: cutoff } }, { deliveredOn: null, orderDate: { lte: cutoff } }] }, take: 500 });
    let n = 0;
    for (const c of due) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const r = await tx.affiliateCommission.updateMany({ where: { id: c.id, creditedAt: null, status: 'verified' }, data: { creditedAt: new Date() } });
          if (r.count !== 1) return;
          if (c.commissionAmount.greaterThan(0)) {
            await tx.walletEntry.create({ data: { affiliateId: c.affiliateId, type: 'credit', kind: 'commission', amount: c.commissionAmount, commissionId: c.id, note: `Order ${c.orderRef}` } });
          }
          n++;
        });
      } catch (e) { this.log.warn(`release ${c.id} failed: ${(e as Error).message}`); }
    }
    return n;
  }

  async balance(affiliateId: number): Promise<Prisma.Decimal> {
    const rows = await this.prisma.walletEntry.groupBy({ by: ['type'], where: { affiliateId }, _sum: { amount: true } });
    const credit = D(rows.find((r) => r.type === 'credit')?._sum.amount ?? 0);
    const debit = D(rows.find((r) => r.type === 'debit')?._sum.amount ?? 0);
    return round2(credit.sub(debit));
  }

  /** Dashboard figures (legacy Earnings::summary). */
  async summary(affiliateId: number) {
    const all = await this.prisma.affiliateCommission.findMany({ where: { affiliateId },
      select: { status: true, eligibleValue: true, discountAmount: true, commissionBase: true, commissionAmount: true, creditedAt: true } });
    const byStatus: Record<string, number> = { pending: 0, verified: 0, returned: 0, cancelled: 0, rejected: 0 };
    let sales = D(0); let base = D(0); let awaiting = D(0); let waiting = D(0); let lost = D(0);
    for (const c of all) {
      byStatus[c.status] = (byStatus[c.status] ?? 0) + 1;
      if (COUNTED.includes(c.status)) { sales = sales.add(c.eligibleValue); base = base.add(c.eligibleValue).add(c.commissionBase === 'order' ? c.discountAmount : 0); }
      if (c.status === 'pending') awaiting = awaiting.add(c.commissionAmount);
      if (c.status === 'verified' && !c.creditedAt) waiting = waiting.add(c.commissionAmount);
      if (LOST.includes(c.status)) lost = lost.add(c.commissionAmount);
    }
    const w = await this.prisma.withdrawal.groupBy({ by: ['status'], where: { affiliateId }, _sum: { amount: true } });
    const paid = D(w.find((r) => r.status === 'paid')?._sum.amount ?? 0);
    const processing = w.filter((r) => ['pending', 'processing'].includes(r.status)).reduce((s, r) => s.add(r._sum.amount ?? 0), D(0));
    const available = await this.balance(affiliateId);
    return { orders: all.length, counted: byStatus.pending + byStatus.verified, byStatus, sales: sales.toNumber(), base: base.toNumber(),
      awaiting: awaiting.toNumber(), waiting: waiting.toNumber(), available: available.toNumber(), processing: processing.toNumber(), paid: paid.toNumber(),
      profit: round2(awaiting.add(waiting).add(available).add(processing).add(paid)).toNumber(), lost: lost.toNumber(),
      lostCount: byStatus.returned + byStatus.cancelled + byStatus.rejected };
  }

  // ─────────── Withdrawals ───────────

  async requestWithdrawal(affiliateId: number, amountRaw: number) {
    const a = await this.prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
    if (a.status !== 'approved') throw new BadRequestException('Your account must be approved before withdrawing.');
    const amount = round2(amountRaw);
    const { minWithdrawal } = await this.config();
    if (amount.lessThan(minWithdrawal)) throw new BadRequestException(`The smallest withdrawal is ₹${minWithdrawal}.`);
    const payTo = a.payoutMethod === 'upi' ? a.upiId : a.payoutMethod === 'bank' ? `${a.bankHolder} · ${a.bankAccount} · ${a.bankIfsc}` : null;
    if (!payTo) throw new BadRequestException('Add your UPI or bank details in your profile first.');
    return this.prisma.$transaction(async (tx) => {
      // Lock the affiliate's ledger by inserting the debit first; balance is re-checked inside the transaction.
      const sums = await tx.walletEntry.groupBy({ by: ['type'], where: { affiliateId }, _sum: { amount: true } });
      const bal = D(sums.find((r) => r.type === 'credit')?._sum.amount ?? 0).sub(D(sums.find((r) => r.type === 'debit')?._sum.amount ?? 0));
      if (amount.greaterThan(bal)) throw new BadRequestException(`You can withdraw up to ₹${round2(bal).toFixed(2)}.`);
      const w = await tx.withdrawal.create({ data: { affiliateId, amount, status: 'pending', payTo, payMethod: a.payoutMethod, payHolder: a.bankHolder,
        payAccount: a.payoutMethod === 'upi' ? a.upiId : a.bankAccount, payIfsc: a.bankIfsc, payKey: randomUUID() } });
      await tx.walletEntry.create({ data: { affiliateId, type: 'debit', kind: 'withdrawal', amount, withdrawalId: w.id, note: 'Withdrawal requested' } });
      return w;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async payWithdrawal(id: number, reference: string, actor: string) {
    if (!reference?.trim()) throw new BadRequestException('Enter the bank/UPI transaction reference.');
    const r = await this.prisma.withdrawal.updateMany({ where: { id, status: { in: ['pending', 'processing'] } }, data: { status: 'paid', reference: reference.trim(), decidedAt: new Date(), sentAt: new Date() } });
    if (!r.count) throw new BadRequestException('This withdrawal is not awaiting payment.');
    const w = await this.prisma.withdrawal.findUniqueOrThrow({ where: { id }, include: { affiliate: true } });
    await this.mail.send({ to: w.affiliate.email, subject: 'Withdrawal paid', html: this.mail.layout('Withdrawal paid',
      `<p>We have sent ₹${w.amount.toFixed(2)} to ${this.mail.escape(w.payTo ?? '')}.</p><p>Reference: ${this.mail.escape(reference)}</p>`) });
    this.log.log(`withdrawal ${id} paid by ${actor}`);
    return w;
  }

  async rejectWithdrawal(id: number, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.withdrawal.updateMany({ where: { id, status: { in: ['pending', 'processing', 'failed'] } }, data: { status: 'rejected', reason: reason?.slice(0, 255) || 'Rejected', decidedAt: new Date() } });
      if (!r.count) throw new BadRequestException('This withdrawal cannot be rejected.');
      const w = await tx.withdrawal.findUniqueOrThrow({ where: { id } });
      await tx.walletEntry.create({ data: { affiliateId: w.affiliateId, type: 'credit', kind: 'refund', amount: w.amount, withdrawalId: w.id, note: `Withdrawal rejected: ${reason ?? ''}`.slice(0, 255) } });
      return w;
    });
  }

  // ─────────── Membership packages ───────────

  async startPackagePurchase(affiliateId: number, key: string, method: 'razorpay' | 'manual', paymentRef?: string, proofPath?: string) {
    const a = await this.prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
    const pkgs = await this.packages();
    const target = pkgs.find((p) => p.key === key);
    if (!target || target.price <= 0) throw new BadRequestException('Choose a paid package.');
    if (target.pct <= (await this.rateFor(a))) throw new BadRequestException('You already earn this rate or higher.');
    const open = await this.prisma.packageRequest.findFirst({ where: { affiliateId, status: { in: ['awaiting_approval', 'pending'] } } });
    if (open) throw new BadRequestException('You already have a package request being reviewed.');
    const req = await this.prisma.packageRequest.create({ data: { affiliateId, packageKey: key, amount: target.price, method, gateway: method === 'razorpay' ? 'razorpay' : 'manual',
      paymentUid: randomUUID().slice(0, 36), previousPackage: a.packageKey, paymentRef: paymentRef ?? null, proofPath: proofPath ?? null,
      status: method === 'manual' ? 'awaiting_approval' : 'initiated' } });
    if (method === 'manual') return { request: req };
    const rzp = await this.razorpay.createOrder(toPaise(target.price), `PKG-${req.id}`, { purpose: 'affiliate_package', package_request_id: String(req.id), affiliate_id: String(affiliateId) });
    await this.prisma.packageRequest.update({ where: { id: req.id }, data: { gatewayOrderId: rzp.id, status: 'pending' } });
    return { request: req, razorpay: { key: this.razorpay.keyId, orderId: rzp.id, amount: toPaise(target.price), currency: 'INR', name: 'MrsMuraari Affiliate', description: `${target.name} package` } };
  }

  async verifyPackagePayment(affiliateId: number, b: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
    if (!this.razorpay.verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature)) throw new BadRequestException('Payment verification failed.');
    const req = await this.prisma.packageRequest.findFirst({ where: { gatewayOrderId: b.razorpay_order_id, affiliateId } });
    if (!req) throw new NotFoundException();
    await this.onPackagePaid(b.razorpay_order_id, b.razorpay_payment_id, toPaise(req.amount));
    return this.prisma.packageRequest.findUnique({ where: { id: req.id } });
  }

  /** Paid packages wait for admin approval (legacy 2026-12-07 approval flow). Idempotent. */
  private async onPackagePaid(gatewayOrderId: string, paymentId: string, amountPaise: number) {
    const req = await this.prisma.packageRequest.findFirst({ where: { gatewayOrderId } });
    if (!req || req.gatewayVerified) return;
    if (amountPaise !== toPaise(req.amount)) { this.log.error(`package ${req.id} amount mismatch`); return; }
    await this.prisma.packageRequest.update({ where: { id: req.id }, data: { gatewayVerified: true, gatewayPaymentId: paymentId, paidAt: new Date(), status: 'awaiting_approval' } });
  }

  async decidePackage(id: number, approve: boolean, remarks: string, approvedBy: string) {
    const req = await this.prisma.packageRequest.findUniqueOrThrow({ where: { id } });
    if (!['awaiting_approval', 'pending'].includes(req.status)) throw new BadRequestException('This request has already been decided.');
    if (approve && req.method === 'razorpay' && !req.gatewayVerified) throw new BadRequestException('Payment has not been verified yet.');
    await this.prisma.$transaction(async (tx) => {
      await tx.packageRequest.update({ where: { id }, data: { status: approve ? 'approved' : 'rejected', adminRemarks: remarks || null, approvedBy, decidedAt: new Date(), activatedAt: approve ? new Date() : null } });
      if (approve) await tx.affiliate.update({ where: { id: req.affiliateId }, data: { packageKey: req.packageKey, packageActivatedAt: new Date() } });
    });
    return this.prisma.packageRequest.findUnique({ where: { id } });
  }

  // ─────────── Announcements ───────────

  async announcementsFor(affiliateId: number) {
    const a = await this.prisma.affiliate.findUniqueOrThrow({ where: { id: affiliateId } });
    const now = new Date();
    const rows = await this.prisma.affiliateAnnouncement.findMany({
      where: { status: 'published', AND: [{ OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] }, { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] },
      orderBy: [{ isPinned: 'desc' }, { publishedAt: 'desc' }], include: { reads: { where: { affiliateId } } }, take: 100,
    });
    return rows.filter((r) => r.targetType === 'all'
      || (r.targetType === 'tier' && ((r.targetTiers as string[]) ?? []).includes(a.packageKey))
      || (r.targetType === 'selected' && ((r.targetIds as number[]) ?? []).map(Number).includes(affiliateId)))
      .map(({ reads, ...r }) => ({ ...r, read: reads.length > 0 }));
  }
}
