import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/server-api';
import { Shell, NavItem } from '@/components/portal/Shell';

export const metadata = { title: { default: 'Affiliate', template: '%s · Affiliate' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV: NavItem[] = [
  { href: '/affiliate/dashboard', label: 'Dashboard' },
  { href: '/affiliate/orders', label: 'My orders' },
  { href: '/affiliate/wallet', label: 'Wallet & withdrawals' },
  { href: '/affiliate/packages', label: 'Commission plans' },
  { href: '/affiliate/announcements', label: 'Announcements' },
  { href: '/affiliate/profile', label: 'Profile & payout' },
];
const BANNER: Record<string, { tone: string; text: string }> = {
  pending: { tone: 'info', text: 'Your application is being reviewed. Your coupon code starts working as soon as you are approved.' },
  suspended: { tone: 'error', text: 'Your affiliate account is suspended: your coupon is paused and withdrawals are on hold. Please contact us.' },
  rejected: { tone: 'error', text: 'Your affiliate application was not approved.' },
};

export default async function AffiliateLayout({ children }: { children: React.ReactNode }) {
  const me = await api<{ name: string; status: string; couponCode: string | null }>('affiliate/me', { portal: 'affiliate' }).catch((e) => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  });
  if (!me) redirect('/affiliate/login');
  const banner = BANNER[me.status];
  return (
    <Shell brand="MrsMuraari Affiliates" nav={NAV} portal="affiliate" user={`${me.name}${me.couponCode ? ` · ${me.couponCode}` : ''}`}>
      {banner && <div className={`alert ${banner.tone}`}>{banner.text}</div>}
      {children}
    </Shell>
  );
}
