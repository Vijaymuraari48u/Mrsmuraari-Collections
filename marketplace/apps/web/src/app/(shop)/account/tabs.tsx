'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [['/account', 'Orders'], ['/account/addresses', 'Addresses'], ['/account/reviews', 'Reviews'], ['/wishlist', 'Wishlist'], ['/account/profile', 'Profile'], ['/account/logout', 'Sign out']] as const;
export function AccountTabs() {
  const path = usePathname();
  return <nav className="tabs">{TABS.map(([href, l]) => <Link key={href} href={href} className={(href === '/account' ? path === '/account' || path.startsWith('/account/orders') : path.startsWith(href)) ? 'active' : ''}>{l}</Link>)}</nav>;
}
