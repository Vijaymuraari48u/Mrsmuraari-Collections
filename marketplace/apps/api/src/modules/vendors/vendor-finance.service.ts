import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { DomainEvents } from '../../common/events';
import { JobsService } from '../../common/infra/jobs.service';
import { RealtimeGateway } from '../../common/infra/realtime.gateway';
import { D, round2 } from '../../common/money';

/**
 * Vendor commission accounting. Kept separate from affiliate commissions.
 * Lifecycle: pending (order confirmed) → eligible (delivered + return window) → settled | reversed.
 * Rates for GST on commission and TCS are settings so finance can align them
 * with current Indian rules before payouts are enabled.
 */
@Injectable()
export class VendorFinanceService implements OnModuleInit {
  private readonly log = new Logger('VendorFinance');

  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly events: DomainEvents,
    private readonly jobs: JobsService, private readonly realtime: RealtimeGateway) {}

  onModuleInit(): void {
    this.events.on('order.confirmed', ({ orderId }) => this.recordForOrder(orderId));
    this.events.on('order.cancelled', ({ orderId }) => this.reverseForOrder(orderId, 'cancelled'));
    this.events.on('order.status', ({ orderId, to }) => (['RETURNED', 'REFUNDED', 'CANCELLED'].includes(to) ? this.reverseForOrder(orderId, to.toLowerCase()) : undefined));
    this.jobs.register('vendors.mark-eligible', () => this.markEligible());
    void this.jobs.repeat('vendors.mark-eligible', 60 * 60_000);
  }

  async recordForOrder(orderId: number) {
    const groups = await this.prisma.orderGroup.findMany({ where: { orderId, vendorId: { not: null } }, include: { items: true, vendor: true } });
    const gstOnCommission = await this.settings.num('vendor.commission_gst_pct', 18);
    const tcsPct = await this.settings.num('vendor.tcs_pct', 1);
    for (const g of groups) {
      for (const item of g.items) {
        const exists = await this.prisma.vendorCommission.findUnique({ where: { orderItemId: item.id } });
        if (exists) continue;
        const value = D(item.lineTotal);
        const pct = D(g.vendor!.commissionPct);
        const commission = round2(value.mul(pct).div(100));
        const commissionTax = round2(commission.mul(gstOnCommission).div(100));
        const tcs = round2(value.mul(tcsPct).div(100));
        await this.prisma.vendorCommission.create({ data: { vendorId: g.vendorId!, orderItemId: item.id, itemValue: value, commissionPct: pct, commission, commissionTax, tcs,
          netPayable: round2(value.sub(commission).sub(commissionTax).sub(tcs)) } });
      }
      const amount = g.items.reduce((s, i) => s.add(i.lineTotal), D(0)).toNumber();
      this.events.emit('vendor.sale', { vendorId: g.vendorId!, orderId, amount });
      this.realtime.toVendor(g.vendorId!, 'order.new', { orderId, groupId: g.id, amount });
      await this.prisma.notification.create({ data: { audience: 'vendor', audienceId: g.vendorId!, type: 'order.new', title: 'New order received', body: `Order worth ₹${amount.toFixed(2)}`, data: { orderId, groupId: g.id } } });
    }
  }

  private async reverseForOrder(orderId: number, reason: string) {
    const r = await this.prisma.vendorCommission.updateMany({ where: { orderItem: { orderId }, status: { in: ['pending', 'eligible'] } }, data: { status: 'reversed' } });
    if (r.count) this.log.log(`reversed ${r.count} vendor commission(s) for order ${orderId} (${reason})`);
  }

  async markEligible(): Promise<number> {
    const days = await this.settings.num('vendor.return_window_days', 7);
    const cutoff = new Date(Date.now() - days * 86400_000);
    const r = await this.prisma.vendorCommission.updateMany({
      where: { status: 'pending', orderItem: { order: { status: OrderStatus.DELIVERED, deliveredAt: { lte: cutoff } } } },
      data: { status: 'eligible' },
    });
    return r.count;
  }

  /** Builds a draft settlement from all eligible, unsettled commission lines up to `periodEnd`. */
  async generateSettlement(vendorId: number, periodEnd = new Date()) {
    const vendor = await this.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId } });
    if (vendor.kycStatus !== 'verified' && !(await this.settings.bool('vendor.allow_unverified_payouts', false))) {
      throw new BadRequestException('Vendor KYC must be verified before settlements can be generated.');
    }
    return this.prisma.$transaction(async (tx) => {
      const lines = await tx.vendorCommission.findMany({ where: { vendorId, status: 'eligible', settlementId: null, createdAt: { lte: periodEnd } } });
      if (!lines.length) throw new BadRequestException('Nothing to settle for this vendor yet.');
      const sum = (k: 'itemValue' | 'commission' | 'commissionTax' | 'tcs' | 'netPayable') => lines.reduce((s, l) => s.add(l[k]), D(0));
      const s = await tx.settlement.create({ data: { vendorId, periodStart: lines.reduce((m, l) => (l.createdAt < m ? l.createdAt : m), lines[0].createdAt), periodEnd,
        grossSales: sum('itemValue'), commission: sum('commission'), taxes: sum('commissionTax').add(sum('tcs')), netPayout: sum('netPayable') } });
      await tx.vendorCommission.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { settlementId: s.id } });
      return s;
    });
  }

  async approveSettlement(id: number) {
    const r = await this.prisma.settlement.updateMany({ where: { id, status: 'draft' }, data: { status: 'approved' } });
    if (!r.count) throw new BadRequestException('Only draft settlements can be approved.');
    return this.prisma.settlement.findUnique({ where: { id } });
  }

  async markSettlementPaid(id: number, reference: string) {
    if (!reference?.trim()) throw new BadRequestException('Enter the bank transfer reference.');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.settlement.updateMany({ where: { id, status: 'approved' }, data: { status: 'paid', reference: reference.trim(), paidAt: new Date() } });
      if (!r.count) throw new BadRequestException('Only approved settlements can be marked paid.');
      await tx.vendorCommission.updateMany({ where: { settlementId: id }, data: { status: 'settled' } });
      return tx.settlement.findUnique({ where: { id } });
    });
  }

  async vendorSummary(vendorId: number) {
    const rows = await this.prisma.vendorCommission.groupBy({ by: ['status'], where: { vendorId }, _sum: { itemValue: true, commission: true, netPayable: true }, _count: { _all: true } });
    const pick = (s: string) => rows.find((r) => r.status === s);
    const n = (v: Prisma.Decimal | null | undefined) => D(v ?? 0).toNumber();
    return {
      pending: n(pick('pending')?._sum.netPayable), eligible: n(pick('eligible')?._sum.netPayable), settled: n(pick('settled')?._sum.netPayable),
      reversed: n(pick('reversed')?._sum.itemValue), grossSales: rows.filter((r) => r.status !== 'reversed').reduce((s, r) => s + n(r._sum.itemValue), 0),
      commissionPaid: rows.filter((r) => r.status !== 'reversed').reduce((s, r) => s + n(r._sum.commission), 0),
    };
  }
}
