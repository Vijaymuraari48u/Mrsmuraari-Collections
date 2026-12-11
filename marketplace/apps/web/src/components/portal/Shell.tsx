'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Portal } from '@/lib/config';

export interface NavItem { href: string; label: string; perm?: string; group?: string }

const allowed = (perms: string[] | undefined, perm?: string) => {
  if (!perm || !perms) return true;
  const [area] = perm.split('.');
  return perms.includes('*') || perms.includes(perm) || perms.includes(`${area}.*`);
};

/** Sidebar layout shared by the admin, vendor and affiliate portals. */
export function Shell({ brand, nav, portal, user, perms, children }: { brand: string; nav: NavItem[]; portal: Portal; user?: string; perms?: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const items = nav.filter((n) => allowed(perms, n.perm));
  let lastGroup: string | undefined;
  const logout = async () => { await fetch(`/api/session/logout?portal=${portal}`, { method: 'POST' }); window.location.href = `/${portal}/login`; };
  return (
    <div className="portal">
      <aside className="side">
        <div className="brand">{brand}</div>
        {items.map((n) => {
          const head = n.group && n.group !== lastGroup ? <div className="grp" key={`g-${n.group}`}>{n.group}</div> : null;
          lastGroup = n.group ?? lastGroup;
          return [head, <Link key={n.href} href={n.href} className={path === n.href || (n.href.split('/').length > 2 && path.startsWith(`${n.href}/`)) ? 'active' : ''}>{n.label}</Link>];
        })}
        <div className="grp">Account</div>
        {user && <div className="small" style={{ padding: '4px 18px', opacity: 0.7 }}>{user}</div>}
        <a href="#" onClick={(e) => { e.preventDefault(); logout(); }}>Sign out</a>
      </aside>
      <main className="main-area">{children}</main>
    </div>
  );
}
