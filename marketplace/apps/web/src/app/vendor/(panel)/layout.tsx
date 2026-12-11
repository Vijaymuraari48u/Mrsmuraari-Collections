import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/server-api';
import { Shell, NavItem } from '@/components/portal/Shell';

export const metadata = { title: { default: 'Seller centre', template: '%s · Seller centre' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV: NavItem[] = [
  { href: '/vendor/dashboard', label: 'Dashboard' },
  { group: 'Catalogue', href: '/vendor/products', label: 'Products & stock' },
  { group: 'Catalogue', href: '/vendor/import', label: 'Bulk upload' },
  { group: 'Sales', href: '/vendor/orders', label: 'Orders' },
  { group: 'Sales', href: '/vendor/returns', label: 'Returns' },
  { group: 'Money', href: '/vendor/payouts', label: 'Earnings & payouts' },
  { group: 'Account', href: '/vendor/profile', label: 'Business, bank & KYC' },
  { group: 'Account', href: '/vendor/support', label: 'Support' },
];

const BANNER: Record<string, { tone: string; text: string }> = {
  PENDING: { tone: 'info', text: 'Your application is under review. Complete your business details and upload KYC documents so we can approve you faster. You can add products once approved.' },
  SUSPENDED: { tone: 'error', text: 'Your seller account is suspended and your listings are hidden. Contact support to resolve this.' },
  REJECTED: { tone: 'error', text: 'Your seller application was not approved. Contact support if you think this is a mistake.' },
};

export default async function VendorLayout({ children }: { children: React.ReactNode }) {
  const me = await api<{ displayName: string; status: string; kycStatus: string }>('vendor/me', { portal: 'vendor' }).catch((e) => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  });
  if (!me) redirect('/vendor/login');
  const banner = BANNER[me.status];
  return (
    <Shell brand="MrsMuraari Seller centre" nav={NAV} portal="vendor" user={me.displayName}>
      {banner && <div className={`alert ${banner.tone}`}>{banner.text}</div>}
      {children}
    </Shell>
  );
}
