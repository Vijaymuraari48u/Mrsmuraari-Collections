import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiOrNull } from '@/lib/server-api';
import { inr, label } from '@/lib/format';
import { TrackPurchase } from '@/components/TrackPurchase';

export const metadata = { title: 'Order placed', robots: { index: false } };

interface S { orderNumber: string; status: string; paymentMethod: string; paymentStatus: string; totalAmount: string | number; items: Array<{ name: string; quantity: number; size: string | null; color: string | null; lineTotal: string | number; image: string | null }> }

export default async function Success({ params, searchParams }: { params: Promise<{ orderNumber: string }>; searchParams: Promise<{ email?: string }> }) {
  const { orderNumber } = await params; const { email } = await searchParams;
  const o = await apiOrNull<S>(`checkout/success/${encodeURIComponent(orderNumber)}`, { portal: 'customer', query: { email } });
  if (!o) notFound();
  return (
    <div className="section" style={{ maxWidth: 720, margin: '0 auto' }}>
      <TrackPurchase orderNumber={o.orderNumber} value={Number(o.totalAmount)}
        items={o.items.map((i) => ({ name: i.name, quantity: i.quantity, price: Number(i.lineTotal) / Math.max(1, i.quantity) }))} />
      <div className="card stack" style={{ padding: 24, textAlign: 'center' }}>
        <div style={{ fontSize: '2.5rem' }}>✓</div>
        <h1 style={{ margin: 0 }}>Thank you for your order!</h1>
        <p>Order <strong>{o.orderNumber}</strong> · {o.paymentMethod === 'cod' ? 'Cash on delivery' : `Payment ${label(o.paymentStatus)}`}</p>
        <p className="muted">We have emailed your order confirmation. You&apos;ll get another update when it ships.</p>
      </div>
      <div className="card stack" style={{ padding: 16, marginTop: 16 }}>
        {o.items.map((i, n) => (
          <div key={n} className="row" style={{ gap: 12 }}>
            {i.image && <img src={i.image} alt="" width={56} height={70} style={{ objectFit: 'cover', borderRadius: 6 }} />}
            <div style={{ flex: 1 }}>{i.name}<div className="small muted">{[i.size, i.color].filter(Boolean).join(' · ')} × {i.quantity}</div></div>
            <strong>{inr(i.lineTotal)}</strong>
          </div>
        ))}
        <div className="row between" style={{ fontWeight: 700 }}><span>Total</span><span>{inr(o.totalAmount)}</span></div>
      </div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
        <Link href={`/account/orders/${o.orderNumber}`} className="btn outline">View order</Link>
        <Link href="/shop" className="btn">Continue shopping</Link>
      </div>
    </div>
  );
}
