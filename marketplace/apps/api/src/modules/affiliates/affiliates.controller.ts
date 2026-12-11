import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { Admin, AffiliateId, Auth, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { SettingsService } from '../../common/settings.service';
import { DOCUMENT_TYPES, IMAGE_TYPES, StorageService } from '../../common/infra/storage.service';
import { AffiliatesService } from './affiliates.service';
import { env } from '../../config/env';
import { normaliseCode, pageParams, toPage } from '../../common/util';

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

@Controller('affiliate')
export class AffiliatePortalController {
  constructor(private readonly prisma: PrismaService, private readonly svc: AffiliatesService, private readonly storage: StorageService) {}

  @Post('apply') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  apply(@Body() b: { name: string; email: string; phone?: string; password: string; socialLink?: string; couponCode?: string }) { return this.svc.apply(b); }

  @Get('packages')
  packages() { return this.svc.packages(); }

  @Get('me') @Auth('affiliate')
  async me(@AffiliateId() id: number) {
    const a = await this.prisma.affiliate.findUniqueOrThrow({ where: { id } });
    const { passwordHash: _p, ...rest } = a;
    return { ...rest, photoUrl: this.storage.url(a.profilePhoto), rate: await this.svc.rateFor(a), referralLink: a.couponCode ? `${env.webUrl}/?ref=${a.couponCode}` : null,
      bankAccount: a.bankAccount ? `XXXX${a.bankAccount.slice(-4)}` : null };
  }

  @Put('me') @Auth('affiliate')
  async update(@AffiliateId() id: number, @Body() b: any) {
    const data: Prisma.AffiliateUpdateInput = {};
    if (b.firstName !== undefined || b.lastName !== undefined) {
      data.firstName = b.firstName?.trim() || null; data.lastName = b.lastName?.trim() || null;
      data.name = [b.firstName, b.lastName].filter(Boolean).join(' ').trim() || undefined;
    }
    for (const k of ['phone', 'socialLink', 'gender'] as const) if (b[k] !== undefined) (data as any)[k] = String(b[k]).trim() || null;
    if (b.address) data.address = { line1: b.address.line1, line2: b.address.line2, city: b.address.city, state: b.address.state, pinCode: b.address.pinCode, country: b.address.country || 'India' };
    if (b.pan !== undefined) {
      const pan = String(b.pan).toUpperCase().trim();
      if (pan && !PAN.test(pan)) throw new BadRequestException('Enter a valid PAN (e.g. ABCDE1234F).');
      data.pan = pan || null;
    }
    if (b.payoutMethod === 'upi') {
      if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(b.upiId ?? '')) throw new BadRequestException('Enter a valid UPI ID.');
      Object.assign(data, { payoutMethod: 'upi', upiId: b.upiId.trim() });
    } else if (b.payoutMethod === 'bank') {
      const ifsc = String(b.bankIfsc ?? '').toUpperCase();
      if (!b.bankHolder?.trim() || !/^\d{9,18}$/.test(b.bankAccount ?? '') || !IFSC.test(ifsc)) throw new BadRequestException('Enter valid bank holder, account number and IFSC.');
      Object.assign(data, { payoutMethod: 'bank', bankHolder: b.bankHolder.trim(), bankAccount: b.bankAccount, bankIfsc: ifsc });
    }
    await this.prisma.affiliate.update({ where: { id }, data });
    return this.me(id);
  }

  @Post('me/photo') @Auth('affiliate') @UseInterceptors(FileInterceptor('file'))
  async photo(@AffiliateId() id: number, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose an image');
    const key = await this.storage.save('affiliates', file, 3 * 1024 * 1024, IMAGE_TYPES);
    await this.prisma.affiliate.update({ where: { id }, data: { profilePhoto: key } });
    return { url: this.storage.url(key) };
  }

  @Get('dashboard') @Auth('affiliate')
  dashboard(@AffiliateId() id: number) { return this.svc.summary(id); }

  @Get('orders') @Auth('affiliate')
  async orders(@AffiliateId() id: number, @Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.AffiliateCommissionWhereInput = { affiliateId: id, ...(q.status ? { status: q.status } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.affiliateCommission.findMany({ where, orderBy: { orderDate: 'desc' }, skip, take }),
      this.prisma.affiliateCommission.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('orders/:id') @Auth('affiliate')
  async order(@AffiliateId() affiliateId: number, @Param('id', ParseIntPipe) id: number) {
    const c = await this.prisma.affiliateCommission.findFirst({ where: { id, affiliateId } });
    if (!c) throw new NotFoundException();
    return c;
  }

  @Get('wallet') @Auth('affiliate')
  async wallet(@AffiliateId() id: number) {
    const [balance, ledger, withdrawals, cfg] = await Promise.all([
      this.svc.balance(id), this.prisma.walletEntry.findMany({ where: { affiliateId: id }, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.withdrawal.findMany({ where: { affiliateId: id }, orderBy: { createdAt: 'desc' }, take: 100 }), this.svc.config(),
    ]);
    return { balance: balance.toNumber(), minWithdrawal: cfg.minWithdrawal, ledger, withdrawals };
  }

  @Post('wallet/withdraw') @Auth('affiliate') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  withdraw(@AffiliateId() id: number, @Body() b: { amount: number }) { return this.svc.requestWithdrawal(id, Number(b.amount)); }

  @Post('packages/purchase') @Auth('affiliate')
  purchase(@AffiliateId() id: number, @Body() b: { package: string; method: 'razorpay' | 'manual'; paymentRef?: string }) {
    return this.svc.startPackagePurchase(id, b.package, b.method === 'manual' ? 'manual' : 'razorpay', b.paymentRef);
  }

  @Post('packages/proof') @Auth('affiliate') @UseInterceptors(FileInterceptor('file'))
  async proof(@AffiliateId() id: number, @UploadedFile() file: Express.Multer.File, @Body() b: { package: string; paymentRef: string }) {
    if (!file) throw new BadRequestException('Attach a payment screenshot.');
    if (!b.paymentRef?.trim()) throw new BadRequestException('Enter the UPI / bank transaction reference.');
    const key = await this.storage.save('package-proofs', file, 5 * 1024 * 1024, DOCUMENT_TYPES);
    return this.svc.startPackagePurchase(id, b.package, 'manual', b.paymentRef.trim(), key);
  }

  @Post('packages/verify') @Auth('affiliate')
  verifyPkg(@AffiliateId() id: number, @Body() b: any) { return this.svc.verifyPackagePayment(id, b); }

  @Get('packages/requests') @Auth('affiliate')
  requests(@AffiliateId() id: number) { return this.prisma.packageRequest.findMany({ where: { affiliateId: id }, orderBy: { createdAt: 'desc' } }); }

  @Get('announcements') @Auth('affiliate')
  announcements(@AffiliateId() id: number) { return this.svc.announcementsFor(id); }

  @Post('announcements/:id/read') @Auth('affiliate')
  async read(@AffiliateId() affiliateId: number, @Param('id', ParseIntPipe) id: number) {
    await this.prisma.affiliateAnnouncementRead.upsert({ where: { announcementId_affiliateId: { announcementId: id, affiliateId } }, create: { announcementId: id, affiliateId }, update: {} });
    return { ok: true };
  }
}

@Controller('admin/affiliates')
export class AdminAffiliatesController {
  constructor(private readonly prisma: PrismaService, private readonly svc: AffiliatesService, private readonly audit: AuditService, private readonly settings: SettingsService,
    private readonly storage: StorageService) {}

  @Get() @Admin('affiliates.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.AffiliateWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.package) where.packageKey = q.package;
    if (q.q) where.OR = [{ name: { contains: q.q } }, { email: { contains: q.q } }, { couponCode: { contains: q.q } }, { phone: { contains: q.q } }];
    const [items, total] = await Promise.all([
      this.prisma.affiliate.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, omit: { passwordHash: true },
        include: { _count: { select: { commissions: true } } } }),
      this.prisma.affiliate.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('settings') @Admin('affiliates.read')
  settingsGet() { return this.svc.config(); }

  @Put('settings') @Admin('affiliates.write')
  async settingsPut(@Body() b: { discountPct?: number; verificationDays?: number; commissionBase?: 'order' | 'paid'; minWithdrawal?: number; enabled?: boolean }, @CurrentPrincipal() p: Principal) {
    if (b.discountPct !== undefined) { if (b.discountPct < 0 || b.discountPct > 100) throw new BadRequestException('Discount must be 0-100%'); await this.settings.set('affiliate.discount_pct', String(b.discountPct)); }
    if (b.verificationDays !== undefined) await this.settings.set('affiliate.verification_days', String(Math.min(120, Math.max(0, Math.floor(b.verificationDays)))));
    if (b.commissionBase) await this.settings.set('affiliate.commission_base', b.commissionBase === 'paid' ? 'paid' : 'order');
    if (b.minWithdrawal !== undefined) await this.settings.set('affiliate.min_withdrawal', String(Math.max(1, b.minWithdrawal)));
    if (b.enabled !== undefined) await this.settings.set('affiliate_enabled', b.enabled ? '1' : '0');
    if (b.discountPct !== undefined) for (const a of await this.prisma.affiliate.findMany({ where: { couponCode: { not: null } }, select: { id: true } })) await this.svc.syncCoupon(a.id).catch(() => undefined);
    await this.audit.record(p, 'affiliate.settings', 'settings', null, undefined, b);
    return this.svc.config();
  }

  @Get('packages') @Admin('affiliates.read')
  packages() { return this.svc.packages(); }

  @Put('packages') @Admin('affiliates.write')
  async savePackages(@Body() b: { packages: Array<{ key: string; name: string; pct: number; price: number; tag?: string }> }) {
    await this.prisma.$transaction(b.packages.map((p, i) => this.prisma.affiliatePackage.upsert({ where: { key: p.key },
      create: { key: p.key, name: p.name, pct: p.pct, price: p.price, tag: p.tag, sortOrder: i }, update: { name: p.name, pct: p.pct, price: p.price, tag: p.tag, sortOrder: i } })));
    return this.svc.packages();
  }

  @Get('package-requests') @Admin('affiliates.read')
  packageRequests(@Query('status') status?: string) {
    return this.prisma.packageRequest.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200, include: { affiliate: { select: { name: true, email: true } } } });
  }

  /** Payment screenshot for a manual (UPI / bank) upgrade. Private: not served under /media; each view is audited. */
  @Get('package-requests/:id/proof') @Admin('affiliates.read')
  async proof(@Param('id', ParseIntPipe) id: number, @Res() res: Response, @CurrentPrincipal() p: Principal) {
    const r = await this.prisma.packageRequest.findUnique({ where: { id }, select: { proofPath: true } });
    if (!r?.proofPath) throw new NotFoundException('No payment proof was uploaded for this request.');
    const file = this.storage.pathFor(r.proofPath);
    if (!file) throw new NotFoundException();
    await this.audit.record(p, 'package.proof.view', 'package_request', id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  }

  @Post('package-requests/:id/decide') @Admin('affiliates.write')
  async decide(@Param('id', ParseIntPipe) id: number, @Body() b: { approve: boolean; remarks?: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.svc.decidePackage(id, !!b.approve, b.remarks ?? '', p.email);
    await this.audit.record(p, b.approve ? 'package.approve' : 'package.reject', 'package_request', id, undefined, b);
    return r;
  }

  @Get('withdrawals') @Admin('affiliates.read')
  withdrawals(@Query('status') status?: string) {
    return this.prisma.withdrawal.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 300, include: { affiliate: { select: { name: true, email: true, pan: true } } } });
  }

  @Post('withdrawals/:id/pay') @Admin('payments.payout')
  async pay(@Param('id', ParseIntPipe) id: number, @Body() b: { reference: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.svc.payWithdrawal(id, b.reference, p.email);
    await this.audit.record(p, 'withdrawal.pay', 'withdrawal', id, undefined, b);
    return r;
  }

  @Post('withdrawals/:id/reject') @Admin('payments.payout')
  async reject(@Param('id', ParseIntPipe) id: number, @Body() b: { reason: string }, @CurrentPrincipal() p: Principal) {
    const r = await this.svc.rejectWithdrawal(id, b.reason);
    await this.audit.record(p, 'withdrawal.reject', 'withdrawal', id, undefined, b);
    return r;
  }

  @Get('commissions') @Admin('affiliates.read')
  async commissions(@Query() q: Record<string, string>) {
    const { page, pageSize, skip, take } = pageParams(q);
    const where: Prisma.AffiliateCommissionWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.affiliateId ? { affiliateId: Number(q.affiliateId) } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.affiliateCommission.findMany({ where, orderBy: { orderDate: 'desc' }, skip, take, include: { affiliate: { select: { name: true, couponCode: true } } } }),
      this.prisma.affiliateCommission.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Put('commissions/:id') @Admin('affiliates.write')
  async setCommission(@Param('id', ParseIntPipe) id: number, @Body() b: { status?: string; affiliateId?: number; notes?: string }, @CurrentPrincipal() p: Principal) {
    const c = await this.prisma.affiliateCommission.findUniqueOrThrow({ where: { id } });
    if (b.affiliateId && c.creditedAt) throw new BadRequestException('This commission was already credited and cannot be reassigned.');
    const r = await this.prisma.affiliateCommission.update({ where: { id }, data: { status: b.status, affiliateId: b.affiliateId, notes: b.notes } });
    if (b.status === 'verified') await this.svc.releaseWallet(r.affiliateId);
    await this.audit.record(p, 'affiliate.commission.update', 'affiliate_commission', id, c, b);
    return r;
  }

  @Post('release-wallet') @Admin('affiliates.write')
  async release() { return { credited: await this.svc.releaseWallet() }; }

  @Get('announcements') @Admin('affiliates.read')
  announcements() { return this.prisma.affiliateAnnouncement.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { reads: true } } } }); }

  @Post('announcements') @Admin('affiliates.write')
  createAnn(@Body() b: any, @CurrentPrincipal() p: Principal) {
    return this.prisma.affiliateAnnouncement.create({ data: { title: b.title, message: b.message, imageUrl: b.imageUrl, ctaText: b.ctaText, ctaUrl: b.ctaUrl,
      targetType: b.targetType ?? 'all', targetTiers: b.targetTiers, targetIds: b.targetIds, status: b.status ?? 'published', isPinned: !!b.isPinned,
      publishedAt: b.publishedAt ? new Date(b.publishedAt) : new Date(), expiresAt: b.expiresAt ? new Date(b.expiresAt) : null, createdById: p.sub } });
  }

  @Put('announcements/:id') @Admin('affiliates.write')
  updateAnn(@Param('id', ParseIntPipe) id: number, @Body() b: any) {
    return this.prisma.affiliateAnnouncement.update({ where: { id }, data: { title: b.title, message: b.message, imageUrl: b.imageUrl, ctaText: b.ctaText, ctaUrl: b.ctaUrl,
      targetType: b.targetType, targetTiers: b.targetTiers, targetIds: b.targetIds, status: b.status, isPinned: b.isPinned,
      publishedAt: b.publishedAt ? new Date(b.publishedAt) : undefined, expiresAt: b.expiresAt === null ? null : b.expiresAt ? new Date(b.expiresAt) : undefined } });
  }

  @Delete('announcements/:id') @Admin('affiliates.write')
  deleteAnn(@Param('id', ParseIntPipe) id: number) { return this.prisma.affiliateAnnouncement.delete({ where: { id } }); }

  @Get('analytics') @Admin('affiliates.read')
  async analytics() {
    const [byStatus, top, totals] = await Promise.all([
      this.prisma.affiliate.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.affiliateCommission.groupBy({ by: ['affiliateId'], where: { status: { in: ['pending', 'verified'] } }, _sum: { eligibleValue: true, commissionAmount: true }, _count: { _all: true },
        orderBy: { _sum: { eligibleValue: 'desc' } }, take: 10 }),
      this.prisma.affiliateCommission.aggregate({ where: { status: { in: ['pending', 'verified'] } }, _sum: { eligibleValue: true, commissionAmount: true }, _count: { _all: true } }),
    ]);
    const names = await this.prisma.affiliate.findMany({ where: { id: { in: top.map((t) => t.affiliateId) } }, select: { id: true, name: true, couponCode: true } });
    return { byStatus, totals, top: top.map((t) => ({ ...t, affiliate: names.find((n) => n.id === t.affiliateId) })) };
  }

  @Get(':id') @Admin('affiliates.read')
  async get(@Param('id', ParseIntPipe) id: number) {
    const a = await this.prisma.affiliate.findUnique({ where: { id }, omit: { passwordHash: true } });
    if (!a) throw new NotFoundException();
    return { ...a, rate: await this.svc.rateFor(a), summary: await this.svc.summary(id) };
  }

  @Put(':id') @Admin('affiliates.write')
  async update(@Param('id', ParseIntPipe) id: number, @Body() b: { status?: any; customPct?: number | null; packageKey?: string; couponCode?: string }, @CurrentPrincipal() p: Principal) {
    const before = await this.prisma.affiliate.findUniqueOrThrow({ where: { id }, omit: { passwordHash: true } });
    const data: Prisma.AffiliateUpdateInput = {};
    if (b.customPct !== undefined) {
      if (b.customPct !== null && (b.customPct < 0 || b.customPct > 50)) throw new BadRequestException('Custom rate must be 0-50%.');
      data.customPct = b.customPct;
    }
    if (b.packageKey) data.packageKey = b.packageKey;
    if (b.couponCode) data.couponCode = normaliseCode(b.couponCode);
    await this.prisma.affiliate.update({ where: { id }, data });
    if (b.status && b.status !== before.status) await this.svc.setStatus(id, b.status);
    else if (b.couponCode) await this.svc.syncCoupon(id);
    await this.audit.record(p, 'affiliate.update', 'affiliate', id, before, b);
    return this.get(id);
  }
}
