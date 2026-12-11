import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/server-api';
import { Shell, NavItem } from '@/components/portal/Shell';
import { VoiceAnnouncer } from '@/components/admin/VoiceAnnouncer';

export const metadata = { title: { default: 'Admin', template: '%s · Admin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV: NavItem[] = [
  { href: '/admin/dashboard', label: 'Dashboard', perm: 'dashboard.read' },
  { group: 'Sales', href: '/admin/orders', label: 'Orders', perm: 'orders.read' },
  { group: 'Sales', href: '/admin/shipping', label: 'Shipping', perm: 'shipping.read' },
  { group: 'Sales', href: '/admin/customers', label: 'Customers', perm: 'customers.read' },
  { group: 'Sales', href: '/admin/coupons', label: 'Coupons', perm: 'coupons.read' },
  { group: 'Sales', href: '/admin/reviews', label: 'Reviews', perm: 'reviews.read' },
  { group: 'Catalogue', href: '/admin/products', label: 'Products', perm: 'catalog.read' },
  { group: 'Catalogue', href: '/admin/categories', label: 'Categories', perm: 'catalog.read' },
  { group: 'Catalogue', href: '/admin/brands', label: 'Brands & attributes', perm: 'catalog.read' },
  { group: 'Catalogue', href: '/admin/import', label: 'Product Import', perm: 'catalog.write' },
  { group: 'Marketplace', href: '/admin/vendors', label: 'Vendors', perm: 'vendors.read' },
  { group: 'Marketplace', href: '/admin/settlements', label: 'Settlements', perm: 'vendors.read' },
  { group: 'Marketplace', href: '/admin/suppliers', label: 'Suppliers (SheScale)', perm: 'suppliers.read' },
  { group: 'Marketplace', href: '/admin/affiliates', label: 'Affiliates', perm: 'affiliates.read' },
  { group: 'Growth', href: '/admin/marketing', label: 'Marketing', perm: 'marketing.read' },
  { group: 'Growth', href: '/admin/content', label: 'Content & blog', perm: 'content.read' },
  { group: 'Growth', href: '/admin/seo', label: 'SEO & redirects', perm: 'seo.read' },
  { group: 'Growth', href: '/admin/ai', label: 'AI assistant', perm: 'ai.read' },
  { group: 'Insights', href: '/admin/reports', label: 'Reports', perm: 'reports.read' },
  { group: 'Insights', href: '/admin/voice', label: 'Voice announcements', perm: 'voice.read' },
  { group: 'Insights', href: '/admin/audit', label: 'Audit log', perm: 'audit.read' },
  { group: 'System', href: '/admin/settings', label: 'Settings', perm: 'settings.read' },
  { group: 'System', href: '/admin/staff', label: 'Staff & roles', perm: 'staff.read' },
  { group: 'System', href: '/admin/profile', label: 'My profile' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await api<{ name: string; email: string; role: string; permissions: string[] }>('admin/auth/me', { portal: 'admin' }).catch((e) => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  });
  if (!me) redirect('/admin/login');
  const canVoice = me.permissions.some((p) => p === '*' || p.startsWith('voice.'));
  return (
    <Shell brand="MrsMuraari Admin" nav={NAV} portal="admin" user={`${me.name} · ${me.role}`} perms={me.permissions}>
      {children}
      {canVoice && <VoiceAnnouncer />}
    </Shell>
  );
}
