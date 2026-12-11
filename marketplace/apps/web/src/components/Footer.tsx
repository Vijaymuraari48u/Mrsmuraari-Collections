import Link from 'next/link';
import { api } from '@/lib/server-api';

export async function Footer() {
  const s = await api<Record<string, string | null>>('content/settings', { revalidate: 300 }).catch(() => ({} as Record<string, string | null>));
  return (
    <footer className="footer">
      <div className="container cols">
        <div><h4>{s.store_name || 'MrsMuraari Collections'}</h4><p>{s.footer_about || 'Handpicked ethnic wear with secure payments and pan-India delivery.'}</p></div>
        <div><h4>Shop</h4><ul><li><Link href="/shop">All products</Link></li><li><Link href="/categories">Categories</Link></li><li><Link href="/track">Track order</Link></li><li><Link href="/wishlist">Wishlist</Link></li></ul></div>
        <div><h4>Help</h4><ul><li><Link href="/contact">Contact us</Link></li><li><Link href="/faq">FAQ</Link></li><li><Link href="/shipping-policy">Shipping policy</Link></li>
          <li><Link href="/refund-return">Refund &amp; returns</Link></li><li><Link href="/cancellation-policy">Cancellation policy</Link></li><li><Link href="/terms-conditions">Terms &amp; conditions</Link></li></ul></div>
        <div><h4>Partner with us</h4><ul><li><Link href="/vendor/register">Sell on MrsMuraari</Link></li><li><Link href="/affiliate/apply">Become an affiliate</Link></li><li><Link href="/about">About us</Link></li></ul>
          {(s.support_email || s.contact_email) && <p className="small">{s.support_email || s.contact_email}</p>}{s.support_phone && <p className="small">{s.support_phone}</p>}</div>
      </div>
      <div className="container small center" style={{ marginTop: 24, opacity: .7 }}>© {new Date().getFullYear()} {s.store_name || 'MrsMuraari Collections'}. All rights reserved.</div>
    </footer>
  );
}
