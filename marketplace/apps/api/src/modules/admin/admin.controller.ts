import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Post, Put, Query, Res } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { Response } from 'express';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { hashPassword, passwordPolicyError } from '../../common/password';
import { pageParams, toPage } from '../../common/util';
import { toNum } from '../../common/money';

/** Every permission the admin UI can grant; '*' = full access, 'area.*' = whole area. */
export const PERMISSIONS = [
  'dashboard.read', 'catalog.read', 'catalog.write', 'orders.read', 'orders.write', 'customers.read', 'customers.write', 'coupons.read', 'coupons.write',
  'vendors.read', 'vendors.write', 'suppliers.read', 'suppliers.write', 'affiliates.read', 'affiliates.write', 'shipping.read', 'shipping.write',
  'reviews.read', 'reviews.write', 'content.read', 'content.write', 'seo.read', 'seo.write', 'marketing.read', 'marketing.write', 'settings.read', 'settings.write',
  'stores.read', 'stores.write', 'staff.read', 'staff.write', 'reports.read', 'audit.read', 'ai.read', 'voice.read', 'voice.write',
  'payments.refund', 'payments.payout',
];

const NON_REVENUE: OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.RETURNED, OrderStatus.REFUNDED];

@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  // ───────── dashboard ─────────
  @Get('dashboard') @Admin('dashboard.read')
  async dashboard() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d30 = new Date(Date.now() - 30 * 86400_000);
    const revenue = (from?: Date) => this.prisma.order.aggregate({ where: { status: { notIn: NON_REVENUE }, paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED] }, ...(from ? { createdAt: { gte: from } } : {}) }, _sum: { totalAmount: true }, _count: { _all: true } });
    const [rToday, r30, rAll, pending, toShip, customers, newCustomers, products, lowStock, pendingReviews, pendingVendors, pendingWithdrawals, recent, daily] = await Promise.all([
      revenue(today), revenue(d30), revenue(),
      this.prisma.order.count({ where: { status: OrderStatus.PENDING } }),
      this.prisma.order.count({ where: { status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.PACKED] } } }),
      this.prisma.user.count(), this.prisma.user.count({ where: { createdAt: { gte: d30 } } }),
      this.prisma.product.count({ where: { status: 'ACTIVE' } }),
      this.prisma.$queryRaw<Array<{ c: bigint }>>`SELECT COUNT(*) c FROM (SELECT f.id FROM offers f JOIN inventory i ON i.offer_id = f.id WHERE f.is_active = 1 GROUP BY f.id HAVING SUM(i.quantity - i.reserved) <= 5) x`,
      this.prisma.review.count({ where: { status: 'pending' } }),
      this.prisma.vendor.count({ where: { status: 'PENDING' } }),
      this.prisma.withdrawal.count({ where: { status: 'pending' } }),
      this.prisma.order.findMany({ orderBy: { id: 'desc' }, take: 10, select: { id: true, orderNumber: true, status: true, paymentStatus: true, totalAmount: true, createdAt: true, guestEmail: true, user: { select: { name: true } } } }),
      this.prisma.$queryRaw<Array<{ day: Date; orders: bigint; revenue: string }>>`
        SELECT DATE(created_at) day, COUNT(*) orders, SUM(CASE WHEN status NOT IN ('CANCELLED','RETURNED','REFUNDED') THEN total_amount ELSE 0 END) revenue
        FROM orders WHERE created_at >= ${d30} GROUP BY DATE(created_at) ORDER BY day`,
    ]);
    return {
      revenue: { today: toNum(rToday._sum.totalAmount), last30: toNum(r30._sum.totalAmount), allTime: toNum(rAll._sum.totalAmount) },
      orders: { today: rToday._count._all, last30: r30._count._all, pending, toShip },
      customers: { total: customers, new30: newCustomers }, products: { active: products, lowStock: Number(lowStock[0]?.c ?? 0) },
      queues: { pendingReviews, pendingVendors, pendingWithdrawals },
      recent: recent.map((o) => ({ ...o, totalAmount: toNum(o.totalAmount) })),
      daily: daily.map((d) => ({ day: d.day, orders: Number(d.orders), revenue: Number(d.revenue ?? 0) })),
    };
  }

  // ───────── customers ─────────
  @Get('customers') @Admin('customers.read')
  async customers(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.UserWhereInput = { ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q } }, { email: { contains: q.q } }, { phone: { contains: q.q } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, skip, take: pageSize, orderBy: { id: 'desc' },
        select: { id: true, name: true, email: true, phone: true, status: true, emailVerifiedAt: true, createdAt: true, affiliateId: true, _count: { select: { orders: true } } } }),
      this.prisma.user.count({ where }),
    ]);
    return toPage(items, total, page, pageSize);
  }

  @Get('customers/export') @Admin('customers.read')
  async exportCustomers(@Res() res: Response) {
    const rows = await this.prisma.user.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, email: true, phone: true, status: true, createdAt: true } });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="customers.csv"');
    res.send(['id,name,email,phone,status,created_at', ...rows.map((r) => [r.id, r.name, r.email, r.phone, r.status, r.createdAt.toISOString()].map(esc).join(','))].join('\n'));
  }

  @Get('customers/:id') @Admin('customers.read')
  async customer(@Param('id', ParseIntPipe) id: number) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, email: true, phone: true, status: true, emailVerifiedAt: true, createdAt: true,
      preferredLanguage: true, affiliate: { select: { id: true, name: true, couponCode: true } }, addresses: true } });
    const [orders, stats] = await Promise.all([
      this.prisma.order.findMany({ where: { userId: id }, orderBy: { id: 'desc' }, take: 50, select: { id: true, orderNumber: true, status: true, paymentStatus: true, totalAmount: true, createdAt: true } }),
      this.prisma.order.aggregate({ where: { userId: id, status: { notIn: NON_REVENUE } }, _sum: { totalAmount: true }, _count: { _all: true } }),
    ]);
    return { ...u, orders: orders.map((o) => ({ ...o, totalAmount: toNum(o.totalAmount) })), lifetimeValue: toNum(stats._sum.totalAmount), orderCount: stats._count._all };
  }

  @Put('customers/:id') @Admin('customers.write')
  async updateCustomer(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; phone?: string; status?: string }, @CurrentPrincipal() p: Principal) {
    if (b.status && !['active', 'blocked'].includes(b.status)) throw new BadRequestException('Status must be active or blocked.');
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { name: true, phone: true, status: true } });
    const u = await this.prisma.user.update({ where: { id }, data: { name: b.name?.trim() || undefined, phone: b.phone?.trim() || undefined, status: b.status }, select: { id: true, name: true, phone: true, status: true } });
    await this.audit.record(p, 'customer.update', 'user', id, before, u);
    return u;
  }

  // ───────── staff & roles ─────────
  @Get('permissions') @Admin('staff.read')
  permissions() { return PERMISSIONS; }

  @Get('roles') @Admin('staff.read')
  roles() { return this.prisma.role.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { admins: true } } } }); }

  @Post('roles') @Admin('staff.write')
  async createRole(@Body() b: { code: string; name: string; permissions: string[] }, @CurrentPrincipal() p: Principal) {
    const perms = this.cleanPerms(b.permissions);
    if (!/^[a-z0-9_-]{2,50}$/.test(b.code ?? '') || !b.name?.trim()) throw new BadRequestException('A role needs a code (a-z, 0-9) and a name.');
    const r = await this.prisma.role.create({ data: { code: b.code, name: b.name.trim(), permissions: perms } });
    await this.audit.record(p, 'role.create', 'role', r.id, undefined, r);
    return r;
  }

  @Put('roles/:id') @Admin('staff.write')
  async updateRole(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; permissions?: string[] }, @CurrentPrincipal() p: Principal) {
    const before = await this.prisma.role.findUniqueOrThrow({ where: { id } });
    if (before.code === 'super_admin' && b.permissions && !b.permissions.includes('*')) throw new BadRequestException('The super admin role must keep full access.');
    const r = await this.prisma.role.update({ where: { id }, data: { name: b.name?.trim() || undefined, permissions: b.permissions ? this.cleanPerms(b.permissions) : undefined } });
    await this.audit.record(p, 'role.update', 'role', id, before, r);
    return r;
  }

  @Delete('roles/:id') @Admin('staff.write')
  async deleteRole(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const r = await this.prisma.role.findUniqueOrThrow({ where: { id }, include: { _count: { select: { admins: true } } } });
    if (r.code === 'super_admin') throw new BadRequestException('The super admin role cannot be deleted.');
    if (r._count.admins) throw new BadRequestException('Reassign the staff using this role first.');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.record(p, 'role.delete', 'role', id, r);
    return { ok: true };
  }

  private cleanPerms(perms: string[] = []) {
    const allowed = new Set([...PERMISSIONS, '*', ...PERMISSIONS.map((x) => `${x.split('.')[0]}.*`)]);
    return [...new Set(perms.filter((x) => allowed.has(x)))];
  }

  @Get('staff') @Admin('staff.read')
  staff() {
    return this.prisma.adminUser.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, email: true, status: true, lastLoginAt: true, lockedUntil: true, storeId: true, role: { select: { id: true, name: true, code: true } } } });
  }

  @Post('staff') @Admin('staff.write')
  async createStaff(@Body() b: { name: string; email: string; password: string; roleId: number; storeId?: number | null }, @CurrentPrincipal() p: Principal) {
    const email = String(b.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid email.');
    const policy = passwordPolicyError(b.password ?? '');
    if (policy) throw new BadRequestException(policy);
    await this.assertCanAssign(p, b.roleId);
    const a = await this.prisma.adminUser.create({ data: { name: b.name?.trim() || 'Staff', email, passwordHash: await hashPassword(b.password), roleId: b.roleId, storeId: b.storeId ?? null },
      select: { id: true, name: true, email: true, roleId: true } });
    await this.audit.record(p, 'staff.create', 'admin_user', a.id, undefined, a);
    return a;
  }

  @Put('staff/:id') @Admin('staff.write')
  async updateStaff(@Param('id', ParseIntPipe) id: number, @Body() b: { name?: string; roleId?: number; status?: string; password?: string; storeId?: number | null; unlock?: boolean }, @CurrentPrincipal() p: Principal) {
    if (p.typ === 'admin' && p.sub === id && (b.status === 'inactive' || b.roleId !== undefined)) throw new ForbiddenException('You cannot change your own role or deactivate yourself.');
    if (b.roleId !== undefined) await this.assertCanAssign(p, b.roleId);
    if (b.status && !['active', 'inactive'].includes(b.status)) throw new BadRequestException('Invalid status');
    const data: Prisma.AdminUserUncheckedUpdateInput = { name: b.name?.trim() || undefined, roleId: b.roleId, status: b.status, storeId: b.storeId };
    if (b.password) { const err = passwordPolicyError(b.password); if (err) throw new BadRequestException(err); data.passwordHash = await hashPassword(b.password); }
    if (b.unlock) { data.failedAttempts = 0; data.lockedUntil = null; }
    const a = await this.prisma.adminUser.update({ where: { id }, data, select: { id: true, name: true, email: true, roleId: true, status: true } });
    await this.audit.record(p, 'staff.update', 'admin_user', id, undefined, { ...a, passwordChanged: !!b.password });
    return a;
  }

  /** Only full-access admins may hand out a full-access role. */
  private async assertCanAssign(p: Principal, roleId: number) {
    const role = await this.prisma.role.findUnique({ where: { id: Number(roleId) } });
    if (!role) throw new BadRequestException('Choose a valid role.');
    const perms = (role.permissions as string[]) ?? [];
    if (perms.includes('*') && !(p.typ === 'admin' && p.perms.includes('*'))) throw new ForbiddenException('Only a super admin can assign full access.');
  }

  // ───────── reports ─────────
  @Get('reports/sales') @Admin('reports.read')
  async sales(@Query('from') from?: string, @Query('to') to?: string, @Query('group') group = 'day') {
    const start = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const end = to ? new Date(new Date(to).getTime() + 86400_000) : new Date();
    const fmt = group === 'month' ? '%Y-%m' : group === 'week' ? '%x-W%v' : '%Y-%m-%d';
    const rows = await this.prisma.$queryRaw<Array<{ period: string; orders: bigint; gross: string; discount: string; shipping: string; tax: string; cancelled: bigint }>>`
      SELECT DATE_FORMAT(created_at, ${fmt}) period, COUNT(*) orders,
        SUM(CASE WHEN status NOT IN ('CANCELLED','RETURNED','REFUNDED') THEN total_amount ELSE 0 END) gross,
        SUM(discount_amount) discount, SUM(shipping_amount) shipping, SUM(tax_amount) tax,
        SUM(CASE WHEN status IN ('CANCELLED','RETURNED','REFUNDED') THEN 1 ELSE 0 END) cancelled
      FROM orders WHERE created_at >= ${start} AND created_at < ${end} GROUP BY period ORDER BY period`;
    return rows.map((r) => ({ period: r.period, orders: Number(r.orders), gross: Number(r.gross ?? 0), discount: Number(r.discount ?? 0), shipping: Number(r.shipping ?? 0), tax: Number(r.tax ?? 0), cancelled: Number(r.cancelled) }));
  }

  @Get('reports/products') @Admin('reports.read')
  async topProducts(@Query('from') from?: string, @Query('to') to?: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const end = to ? new Date(new Date(to).getTime() + 86400_000) : new Date();
    const rows = await this.prisma.$queryRaw<Array<{ product_id: number; name: string; units: bigint; revenue: string }>>`
      SELECT oi.product_id, oi.product_name name, SUM(oi.quantity) units, SUM(oi.line_total) revenue
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.created_at >= ${start} AND o.created_at < ${end} AND o.status NOT IN ('CANCELLED','RETURNED','REFUNDED')
      GROUP BY oi.product_id, oi.product_name ORDER BY units DESC LIMIT 50`;
    return rows.map((r) => ({ productId: r.product_id, name: r.name, units: Number(r.units), revenue: Number(r.revenue ?? 0) }));
  }

  @Get('reports/sellers') @Admin('reports.read')
  async sellers(@Query('from') from?: string, @Query('to') to?: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 30 * 86400_000);
    const end = to ? new Date(new Date(to).getTime() + 86400_000) : new Date();
    const rows = await this.prisma.$queryRaw<Array<{ seller_type: string; vendor_id: number | null; supplier_id: number | null; groups: bigint; revenue: string }>>`
      SELECT g.seller_type, g.vendor_id, g.supplier_id, COUNT(*) \`groups\`, SUM(g.subtotal) revenue
      FROM order_groups g JOIN orders o ON o.id = g.order_id
      WHERE o.created_at >= ${start} AND o.created_at < ${end} AND o.status NOT IN ('CANCELLED','RETURNED','REFUNDED')
      GROUP BY g.seller_type, g.vendor_id, g.supplier_id ORDER BY revenue DESC`;
    return rows.map((r) => ({ sellerType: r.seller_type, vendorId: r.vendor_id, supplierId: r.supplier_id, orders: Number(r.groups), revenue: Number(r.revenue ?? 0) }));
  }

  // ───────── audit log ─────────
  @Get('audit') @Admin('audit.read')
  async auditLog(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.AuditLogWhereInput = { ...(q.entity ? { entity: q.entity } : {}), ...(q.action ? { action: { contains: q.action } } : {}),
      ...(q.actorType ? { actorType: q.actorType } : {}), ...(q.actorId ? { actorId: Number(q.actorId) } : {}) };
    const [items, total] = await Promise.all([this.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip, take: pageSize }), this.prisma.auditLog.count({ where })]);
    return toPage(items, total, page, pageSize);
  }
}
