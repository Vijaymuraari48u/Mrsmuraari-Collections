import Link from 'next/link';
import { Suspense } from 'react';
import { api, session } from '@/lib/server-api';
import { HeaderClient } from './HeaderClient';

interface Cat { id: number; name: string; slug: string; children: Cat[] }
interface Ann { id: number; messageText: string; linkUrl: string | null; openNewTab: boolean }

export async function Header() {
  const [cats, anns, signedIn] = await Promise.all([
    api<Cat[]>('catalog/categories', { query: { nav: 1 }, revalidate: 300 }).catch(() => [] as Cat[]),
    api<Ann[]>('content/announcements', { revalidate: 120 }).catch(() => [] as Ann[]),
    session('customer'),
  ]);
  const a = anns[0];
  return (
    <>
      {a && <div className="announce">{a.linkUrl ? <a href={a.linkUrl} target={a.openNewTab ? '_blank' : undefined} rel="noopener">{a.messageText}</a> : a.messageText}</div>}
      <header className="header">
        <div className="bar">
          <Link href="/" className="logo">MrsMuraari</Link>
          <Suspense fallback={<div className="search" />}><HeaderClient signedIn={signedIn} /></Suspense>
        </div>
        <nav className="nav" aria-label="Categories">
          <ul>
            <li><Link href="/shop">Shop all</Link></li>
            {cats.map((c) => (
              <li key={c.id}>
                <Link href={`/shop/category/${c.slug}`}>{c.name}</Link>
                {c.children?.length > 0 && <div className="sub">{c.children.map((s) => <Link key={s.id} href={`/shop/category/${s.slug}`}>{s.name}</Link>)}</div>}
              </li>
            ))}
            <li><Link href="/blog">Blog</Link></li>
          </ul>
        </nav>
      </header>
    </>
  );
}
