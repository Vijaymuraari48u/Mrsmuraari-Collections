import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { apiOrNull } from '@/lib/server-api';
import { date, dateTime, inr, label } from '@/lib/format';
import { OrderActions } from './actions';

interface Item { id: number; productName: string; image: string | null; size: string | null; color: string | null; quantity: number; unitPrice: string; lineTotal: string; productSlug?: string | null }
interface Order {
  id: number; orderNumber: string; status: string; paymentStatus: string; paymentMethod: string; createdAt: string; deliveredAt: string | null; expectedDelivery: string | null;
  subtotal: string; shippingAmount: string; discountAmount: string; taxAmount: string; totalAmount: string; couponCode: string | null; returnStatus: string;
  shipping: Record<string, string | null> | null; items: Item[]; history: Array<{ id: number; status: string; notes: string | null; createdAt: string }>;
  shipments: Array<{ id: number; courierName: string | null; awbNumber: string | null; trackingUrl: string | null; status: string; events: Array<{ id: number; normalizedStatus: string | null; rawStatus: string | null; location: string | null; eventTime: string }> }>;
  refunds: Array<{ id: number; amount: string; status: string; createdAt: string }>; returns: Array<{ id: number; status: string; reason: string; createdAt: string }>;
}

export default async function OrderDetail({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await params;
  // Legacy /profile/order/123 links used the numeric id; order numbers are AUR-000123.
  if (/^\d+$/.test(orderNumber)) redirect(`/account/orders/AUR-${orderNumber.padStart(6, '0')}`);
  const o = await apiOrNull<Order>(`account/orders/${encodeURIComponent(orderNumber)}`, { portal: 'customer' });
  if (!o) notFound();
  const a = o.shipping ?? {};
  const n = (v: string | null | undefined) => Number(v ?? 0);
  return (
    <div className="stack">
      <div className="row between">
        <div><Link href="/account" className="small">← All orders</Link><h2 style={{ margin: '4px 0' }}>Order {o.orderNumber}</h2><div className="small muted">Placed {dateTime(o.createdAt)}</div></div>
        <span className="badge">{label(o.status)}</span>
      </div>
      <div className="two-col">
        <div className="stack">
          <div className="card stack" style={{ padding: 16 }}>
            {o.items.map((i) => (
              <div key={i.id} className="row" style={{ gap: 12 }}>
                {i.image && <img src={i.image} alt="" width={60} height={76} style={{ objectFit: 'cover', borderRadius: 6 }} />}
                <div style={{ flex: 1 }}>{i.productName}<div className="small muted">{[i.size && `Size ${i.size}`, i.color].filter(Boolean).join(' · ')} × {i.quantity}</div></div>
                <strong>{inr(i.lineTotal)}</strong>
              </div>
            ))}
          </div>
          {o.shipments.map((s) => (
            <div key={s.id} className="card stack" style={{ padding: 16 }}>
              <h3 style={{ margin: 0 }}>Shipment</h3>
              <div className="small">{s.courierName ?? 'Courier'} {s.awbNumber && <>· AWB <strong>{s.awbNumber}</strong></>} · {label(s.status)} {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer"><u>Track on courier site</u></a>}</div>
              <ul className="timeline">{s.events.map((e) => <li key={e.id}><strong>{label(e.normalizedStatus ?? e.rawStatus)}</strong><div className="small muted">{[e.location, dateTime(e.eventTime)].filter(Boolean).join(' · ')}</div></li>)}</ul>
            </div>
          ))}
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Order history</h3>
            <ul className="timeline">{o.history.map((h) => <li key={h.id}><strong>{label(h.status)}</strong><div className="small muted">{dateTime(h.createdAt)}{h.notes ? ` · ${h.notes}` : ''}</div></li>)}</ul>
          </div>
        </div>
        <div className="stack">
          <div className="card stack" style={{ padding: 16 }}>
            <div className="row between"><span>Subtotal</span><span>{inr(o.subtotal)}</span></div>
            {n(o.discountAmount) > 0 && <div className="row between"><span>Discount{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>−{inr(o.discountAmount)}</span></div>}
            <div className="row between"><span>Shipping</span><span>{n(o.shippingAmount) ? inr(o.shippingAmount) : 'Free'}</span></div>
            {n(o.taxAmount) > 0 && <div className="row between"><span>Tax</span><span>{inr(o.taxAmount)}</span></div>}
            <div className="row between" style={{ fontWeight: 700 }}><span>Total</span><span>{inr(o.totalAmount)}</span></div>
            <div className="small muted">{o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Paid online'} · {label(o.paymentStatus)}</div>
            {o.expectedDelivery && !o.deliveredAt && <div className="small">Expected delivery: {date(o.expectedDelivery)}</div>}
            {o.deliveredAt && <div className="small">Delivered on {date(o.deliveredAt)}</div>}
          </div>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ marginTop: 0 }}>Delivery address</h3>
            <div className="small" style={{ whiteSpace: 'pre-line' }}>{[a.name, a.addressLine, a.addressLine2, a.landmark, [a.city, a.state, a.pincode].filter(Boolean).join(', '), a.phone].filter(Boolean).join('\n')}</div>
          </div>
          {o.refunds.length > 0 && <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Refunds</h3>{o.refunds.map((r) => <div key={r.id}>{inr(r.amount)} · {label(r.status)} · {date(r.createdAt)}</div>)}</div>}
          {o.returns.length > 0 && <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Returns</h3>{o.returns.map((r) => <div key={r.id}>{label(r.status)} · {r.reason}</div>)}</div>}
          <OrderActions orderNumber={o.orderNumber} status={o.status} deliveredAt={o.deliveredAt} hasReturn={!!o.returnStatus && o.returnStatus !== 'None'} items={o.items.map((i) => ({ id: i.id, name: i.productName }))} />
        </div>
      </div>
    </div>
  );
}
