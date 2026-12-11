'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, FormModal } from '@/components/admin/kit';
import { dateTime, inr, label, statusTone } from '@/lib/format';

export default function VendorOrder() {
  const { id } = useParams<{ id: string }>();
  const { data: g, error, reload } = useLoad<any>(`vendor/orders/${id}`);
  const [ship, setShip] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (error) return <div className="alert error">{error}</div>;
  if (!g) return <div className="skeleton" style={{ height: 200 }} />;
  const move = async (status: string) => { setMsg(null); try { await call(`vendor/orders/${g.id}/status`, { method: 'PUT', body: { status } }); setMsg({ ok: true, text: `Marked ${label(status).toLowerCase()}.` }); reload(); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  const s = g.order.shipping ?? {};
  const canProcess = g.status === 'CONFIRMED';
  const canPack = ['CONFIRMED', 'PROCESSING'].includes(g.status);
  const canShip = ['CONFIRMED', 'PROCESSING', 'PACKED'].includes(g.status);
  return (
    <>
      <PageHead title={`Order ${g.order.orderNumber}`}>
        <span className={`badge ${statusTone(g.status)}`}>{label(g.status)}</span>
        {canProcess && <button className="btn small outline" onClick={() => move('PROCESSING')}>Start processing</button>}
        {canPack && <button className="btn small outline" onClick={() => move('PACKED')}>Mark packed</button>}
        {canShip && <button className="btn small" onClick={() => setShip(true)}>Mark shipped…</button>}
      </PageHead>
      <div className="small muted" style={{ marginTop: -8, marginBottom: 12 }}><Link href="/vendor/orders">← Orders</Link> · Placed {dateTime(g.order.createdAt)} · {g.order.paymentMethod === 'cod' ? 'Cash on delivery — collect payment on delivery' : 'Prepaid'}</div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="two-col">
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Items to ship</h3>
          <table className="t"><thead><tr><th>Item</th><th>SKU</th><th>Qty</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
            <tbody>{(g.items ?? []).map((i: any) => (
              <tr key={i.id}><td>{i.productName}<div className="small muted">{[i.size, i.color].filter(Boolean).join(' · ')}</div></td><td className="small">{i.sku}</td><td>{i.quantity}</td><td style={{ textAlign: 'right' }}>{inr(i.lineTotal)}</td></tr>
            ))}</tbody></table>
          <div className="row between" style={{ marginTop: 8, fontWeight: 700 }}><span>Your order value</span><span>{inr(g.subtotal)}</span></div>
          {(g.order.shipments ?? []).map((sh: any) => (
            <div key={sh.id} className="small" style={{ marginTop: 10 }}>Shipped via {sh.courierName ?? '—'} · AWB {sh.awbNumber}{sh.trackingUrl && <> · <a href={sh.trackingUrl} target="_blank" rel="noopener noreferrer"><u>Track</u></a></>}</div>
          ))}
        </div>
        <div className="card small" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Ship to</h3>
          <div style={{ whiteSpace: 'pre-line' }}>{[s.name, s.addressLine, s.addressLine2, s.landmark, [s.city, s.state, s.pincode].filter(Boolean).join(', '), s.phone].filter(Boolean).join('\n')}</div>
        </div>
      </div>
      {ship && <FormModal title="Mark shipped" submitLabel="Mark shipped" onClose={() => setShip(false)}
        fields={[{ key: 'courier', label: 'Courier', required: true }, { key: 'awb', label: 'AWB / tracking number', required: true }, { key: 'trackingUrl', label: 'Tracking link (optional)', full: true }]}
        onSubmit={async (v) => { await call(`vendor/orders/${g.id}/status`, { method: 'PUT', body: { status: 'SHIPPED', ...v } }); setMsg({ ok: true, text: 'Marked shipped. The customer can now track it.' }); reload(); }} />}
    </>
  );
}
