import { redirect } from 'next/navigation';
import { session } from '@/lib/server-api';
import { AccountTabs } from './tabs';

export const metadata = { robots: { index: false } };

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  if (!(await session('customer'))) redirect('/login?next=/account');
  return <div className="section"><h1>My account</h1><AccountTabs />{children}</div>;
}
