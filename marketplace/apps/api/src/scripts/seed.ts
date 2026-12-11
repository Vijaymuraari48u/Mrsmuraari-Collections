/**
 * Idempotent base data: default store, staff roles, affiliate packages,
 * shipping providers, the SheScale supplier and (optionally) a first super
 * admin. Safe to run repeatedly and after the legacy import — it never
 * overwrites existing rows.
 *
 *   SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD  create the first super admin if no admin exists.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, passwordPolicyError } from '../common/password';
import { DEFAULT_PACKAGES } from '../modules/affiliates/affiliates.service';

const prisma = new PrismaClient();

const ROLES: Array<{ code: string; name: string; permissions: string[] }> = [
  { code: 'super_admin', name: 'Super admin', permissions: ['*'] },
  { code: 'store_manager', name: 'Store manager', permissions: ['dashboard.read', 'catalog.*', 'orders.*', 'customers.*', 'coupons.*', 'reviews.*', 'content.*', 'seo.*', 'shipping.*', 'reports.read', 'payments.refund', 'voice.*'] },
  { code: 'order_manager', name: 'Order & shipping', permissions: ['dashboard.read', 'orders.*', 'shipping.*', 'customers.read', 'voice.read'] },
  { code: 'catalog_manager', name: 'Catalogue manager', permissions: ['dashboard.read', 'catalog.*', 'suppliers.*', 'seo.*'] },
  { code: 'marketplace_manager', name: 'Marketplace (vendors)', permissions: ['dashboard.read', 'vendors.*', 'catalog.read', 'orders.read', 'reports.read', 'payments.payout'] },
  { code: 'affiliate_manager', name: 'Affiliate manager', permissions: ['dashboard.read', 'affiliates.*', 'payments.payout'] },
  { code: 'marketing', name: 'Marketing', permissions: ['dashboard.read', 'marketing.*', 'content.*', 'seo.*', 'coupons.*'] },
  { code: 'support', name: 'Customer support', permissions: ['dashboard.read', 'orders.read', 'customers.read', 'reviews.*', 'content.read'] },
];

async function main() {
  const store = await prisma.store.upsert({ where: { code: 'mrsmuraari' }, update: {}, create: { code: 'mrsmuraari', name: 'MrsMuraari Collections', isDefault: true, currency: 'INR', locale: 'en-IN' } });
  for (const host of ['mrsmuraari.com', 'www.mrsmuraari.com', 'localhost']) {
    await prisma.storeDomain.upsert({ where: { hostname: host }, update: {}, create: { storeId: store.id, hostname: host, isPrimary: host === 'mrsmuraari.com' } });
  }
  for (const r of ROLES) await prisma.role.upsert({ where: { code: r.code }, update: {}, create: r });
  for (const [i, p] of DEFAULT_PACKAGES.entries()) {
    await prisma.affiliatePackage.upsert({ where: { key: p.key }, update: {}, create: { key: p.key, name: p.name, pct: p.pct, price: p.price, tag: p.tag, sortOrder: i } });
  }
  await prisma.shippingProvider.upsert({ where: { code: 'shiprocket' }, update: {}, create: { code: 'shiprocket', name: 'Shiprocket', isActive: true, isDefault: true, priority: 1,
    capabilities: { cod: true, prepaid: true, ndr: true, rto: true, reverse: true } } });
  await prisma.shippingProvider.upsert({ where: { code: 'ithink' }, update: {}, create: { code: 'ithink', name: 'iThink Logistics', isActive: true, isDefault: false, priority: 2,
    capabilities: { cod: true, prepaid: true, ndr: false, rto: true, reverse: false } } });
  await prisma.supplier.upsert({ where: { code: 'shescale' }, update: {}, create: { code: 'shescale', name: 'SheScale', adapter: 'shescale', config: { marginType: 'percentage', marginValue: 40 } } });
  await prisma.warehouse.upsert({ where: { code: 'MM-MAIN' }, update: {}, create: { code: 'MM-MAIN', name: 'MrsMuraari main warehouse' } });

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  if (email && (await prisma.adminUser.count()) === 0) {
    const err = passwordPolicyError(password);
    if (err) throw new Error(`SEED_ADMIN_PASSWORD: ${err}`);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'super_admin' } });
    await prisma.adminUser.create({ data: { name: 'Administrator', email, passwordHash: await hashPassword(password), roleId: role.id } });
    console.log(`Created super admin ${email}`);
  }
  console.log('Seed complete.');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
