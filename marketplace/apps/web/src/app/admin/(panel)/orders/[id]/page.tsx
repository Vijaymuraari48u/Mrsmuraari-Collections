'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, FormModal } from '@/components/admin/kit';
import { ORDER_STATUSES } from '@/lib/constants';
import { dateTime, inr, label, statusTone } from '@/lib/format';

type Any = Record<string, any>;
interface Quote { provider: string; courierId: string; courierName: string; total: number; etaDays: number | null; cod: boolean }

export default function AdminOrder() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, reload } = useLoad<Any>(`admin/orders/${id}`);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [modal, setModal] = useState<'status' | 'refund' | 'address' | null>(null);
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, text: ok }); reload(); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };

  if (error) return <div className="alert error">{error}</div>;
  if (!o) return <div className="skeleton" style={{ height: 300 }} />;
  const s = (o.shipping ?? {}) as Any;
  const n = (v: unknown) => Number(v ?? 0);
  const refunded = (o.refunds ?? []).reduce((t: number, r: Any) => t + (r.status === 'failed' ? 0 : n(r.amount)), 0);

  return (
    <>
      <PageHead title={`Order ${o.orderNumber}`}>
        <span className={`badge ${statusTone(o.status)}`}>{label(o.status)}</span>
        <span className={`badge ${statusTone(o.paymentStatus)}`}>{label(o.paymentStatus)}</span>
        <a className="btn small outline" href={`/api/admin/orders/${o.id}/invoice`} target="_blank" rel="noopener">Invoice</a>
        <button className="btn small" onClick={() => setModal('status')}>Update status</button>
      </PageHead>
      <div className="small muted" style={{ marginTop: -8, marginBottom: 12 }}><Link href="/admin/orders">← Orders</Link> · Placed {dateTime(o.createdAt)} · {o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Razorpay'}</div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}

      <div className="two-col">
        <div className="stack">
          {(o.groups ?? []).map((g: Any) => (
            <div key={g.id} className="card" style={{ padding: 16 }}>
              <div className="row between"><strong>{g.sellerType === 'FIRST_PARTY' ? 'MrsMuraari (own stock)' : g.sellerType === 'VENDOR' ? `Vendor: ${g.vendor?.displayName ?? g.vendorId}` : 'Supplier (SheScale)'}</strong><span className={`badge ${statusTone(g.status)}`}>{label(g.status)}</span></div>
              <table className="t" style={{ marginTop: 8 }}>
                <thead><tr><th>Item</th><th>SKU</th><th>Qty</th><th style={{ textAlign: 'right' }}>Price</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                <tbody>{(o.items ?? []).filter((i: Any) => i.orderGroupId === g.id || (!i.orderGroupId && o.groups.length === 1)).map((i: Any) => (
                  <tr key={i.id}><td><div className="row">{i.image && <img src={i.image} alt="" width={36} height={46} style={{ objectFit: 'cover', borderRadius: 4 }} />}<span>{i.productName}<div className="small muted">{[i.size, i.color].filter(Boolean).join(' · ')}</div></span></div></td>
                    <td className="small">{i.sku}</td><td>{i.quantity}</td><td style={{ textAlign: 'right' }}>{inr(i.unitPrice)}</td><td style={{ textAlign: 'right' }}>{inr(i.lineTotal)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ))}

          <div className="card stack" style={{ padding: 16 }}>
            <div className="row between"><h3 style={{ margin: 0 }}>Shipping</h3>
              <div className="row">
                <button className="btn small outline" onClick={() => run(async () => setQuotes(await call<Quote[]>(`admin/shipping/orders/${o.id}/rates`, { method: 'POST' })), 'Rates loaded.')}>Compare courier rates</button>
              </div>
            </div>
            {quotes && (quotes.length ? (
              <table className="t"><thead><tr><th>Courier</th><th>Provider</th><th>ETA</th><th>COD</th><th style={{ textAlign: 'right' }}>Cost</th><th /></tr></thead>
                <tbody>{quotes.map((q) => (
                  <tr key={`${q.provider}-${q.courierId}`}><td>{q.courierName}</td><td>{q.provider}</td><td>{q.etaDays ? `${q.etaDays} d` : '—'}</td><td>{q.cod ? 'Yes' : 'No'}</td><td style={{ textAlign: 'right' }}>{inr(q.total)}</td>
                    <td><button className="btn small" onClick={() => run(async () => { await call(`admin/shipping/orders/${o.id}/book`, { body: { provider: q.provider, courierId: q.courierId } }); setQuotes(null); }, 'Shipment booked.')}>Book</button></td></tr>
                ))}</tbody></table>
            ) : <div className="small muted">No courier could serve this PIN code. You can still mark the order shipped manually with a tracking number.</div>)}
            {(o.shipments ?? []).map((sh: Any) => (
              <div key={sh.id} className="card" style={{ padding: 12 }}>
                <div className="row between">
                  <span><strong>{sh.courierName ?? sh.providerCode}</strong> · AWB {sh.awbNumber ?? '—'} · <span className={`badge ${statusTone(sh.status)}`}>{label(sh.status)}</span>{sh.isCancelled && <span className="badge bad">Cancelled</span>}</span>
                  <span className="row">
                    {sh.labelUrl && <a className="btn small ghost" href={sh.labelUrl} target="_blank" rel="noopener noreferrer">Label</a>}
                    {sh.trackingUrl && <a className="btn small ghost" href={sh.trackingUrl} target="_blank" rel="noopener noreferrer">Track</a>}
                    {!sh.isCancelled && <button className="btn small ghost" onClick={() => run(() => call(`admin/shipping/shipments/${sh.id}/sync`, { method: 'POST' }), 'Tracking refreshed.')}>Refresh</button>}
                    {!sh.isCancelled && <button className="btn small ghost" style={{ color: 'var(--bad)' }} onClick={() => confirm('Cancel this shipment with the courier?') && run(() => call(`admin/shipping/shipments/${sh.id}/cancel`, { body: {} }), 'Shipment cancelled.')}>Cancel</button>}
                  </span>
                </div>
                <ul className="timeline" style={{ marginTop: 8 }}>{(sh.events ?? []).slice(0, 8).map((e: Any) => <li key={e.id}><strong>{label(e.normalizedStatus ?? e.rawStatus)}</strong> <span className="small muted">{e.location} · {dateTime(e.eventTime)}</span></li>)}</ul>
              </div>
            ))}
          </div>

          {(o.supplierOrders ?? []).length > 0 && (
            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ marginTop: 0 }}>Supplier orders</h3>
              {o.supplierOrders.map((so: Any) => (
                <div key={so.id} className="row between small" style={{ padding: '4px 0' }}>
                  <span>#{so.id} · {so.externalOrderId ?? 'not sent'} · <span className={`badge ${statusTone(so.status)}`}>{label(so.status)}</span> {so.errorMessage && <span style={{ color: 'var(--bad)' }}>{so.errorMessage}</span>}</span>
                  <span className="row">
                    <button className="btn small ghost" onClick={() => run(() => call(`admin/suppliers/orders/track/${so.id}`, { method: 'POST' }), 'Tracking refreshed.')}>Track</button>
                  </span>
                </div>
              ))}
              <button className="btn small outline" onClick={() => run(() => call(`admin/suppliers/orders/${o.id}/forward`, { method: 'POST' }), 'Sent to supplier.')}>Re-send to supplier</button>
            </div>
          )}

          {(o.returns ?? []).length > 0 && (
            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ marginTop: 0 }}>Return requests</h3>
              {o.returns.map((r: Any) => (
                <div key={r.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                  <span><span className={`badge ${statusTone(r.status)}`}>{label(r.status)}</span> {r.reason} <span className="small muted">{dateTime(r.createdAt)}</span>
                    {(r.pickupAwb || r.pickupRef) && <div className="small">Return pickup: {r.pickupProvider} · AWB {r.pickupAwb ?? 'pending'} · {r.pickupStatus ?? ''}</div>}</span>
                  <span className="row">{['approved', 'received', 'rejected', 'closed'].filter((st) => st !== r.status).map((st) => (
                    <button key={st} className="btn small ghost" onClick={() => run(() => call(`admin/orders/returns/${r.id}`, { method: 'PUT', body: { status: st } }), `Return ${st}.`)}>{label(st)}</button>
                  ))}
                  {r.status === 'approved' && !r.pickupAwb && !r.pickupRef && <button className="btn small" onClick={() => { if (confirm('Book an iThink courier to collect this return from the customer?')) run(() => call(`admin/shipping/returns/${r.id}/pickup`, { method: 'POST' }), 'Return pickup booked.'); }}>Book return pickup</button>}
                  {r.pickupAwb && <button className="btn small ghost" onClick={() => run(() => call(`admin/shipping/returns/${r.id}/pickup/track`, { method: 'POST' }), 'Pickup status updated.')}>Track pickup</button>}</span>
                </div>
              ))}
            </div>
          )}

          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ marginTop: 0 }}>History</h3>
            <ul className="timeline">{(o.history ?? []).map((h: Any) => <li key={h.id}><strong>{label(h.status)}</strong> <span className="small muted">{dateTime(h.createdAt)} · {h.actor ?? 'system'}</span>{h.notes && <div className="small">{h.notes}</div>}</li>)}</ul>
          </div>
        </div>

        <div className="stack">
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Customer</h3>
            <div>{o.user ? <Link href={`/admin/customers/${o.user.id}`}><u>{o.user.name}</u></Link> : <>{o.guestName} <span className="badge">Guest</span></>}</div>
            <div className="small">{o.user?.email ?? o.guestEmail}<br />{o.user?.phone ?? o.guestPhone ?? s.phone}</div>
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <div className="row between"><h3 style={{ margin: 0 }}>Delivery address</h3><button className="btn small ghost" onClick={() => setModal('address')}>Edit</button></div>
            <div className="small" style={{ whiteSpace: 'pre-line' }}>{[s.name, s.company, s.addressLine, s.addressLine2, s.landmark, [s.city, s.state, s.pincode].filter(Boolean).join(', '), s.phone].filter(Boolean).join('\n')}</div>
            {o.notes && <div className="small"><strong>Notes:</strong> {o.notes}</div>}
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Payment</h3>
            <div className="row between"><span>Subtotal</span><span>{inr(o.subtotal)}</span></div>
            {n(o.discountAmount) > 0 && <div className="row between"><span>Discount {o.couponCode && `(${o.couponCode})`}</span><span>−{inr(o.discountAmount)}</span></div>}
            <div className="row between"><span>Shipping</span><span>{inr(o.shippingAmount)}</span></div>
            {n(o.taxAmount) > 0 && <div className="row between"><span>Tax</span><span>{inr(o.taxAmount)}</span></div>}
            <div className="row between" style={{ fontWeight: 700 }}><span>Total</span><span>{inr(o.totalAmount)}</span></div>
            {refunded > 0 && <div className="row between" style={{ color: 'var(--bad)' }}><span>Refunded</span><span>−{inr(refunded)}</span></div>}
            {(o.payments ?? []).map((p: Any) => <div key={p.id} className="small muted">{p.provider} · {p.providerPaymentId ?? p.providerOrderId} · {label(p.status)}</div>)}
            {o.paymentStatus !== 'PENDING' && refunded < n(o.totalAmount) && <button className="btn small outline" onClick={() => setModal('refund')}>Refund…</button>}
          </div>
          {o.affiliateCommission && (
            <div className="card small" style={{ padding: 16 }}>
              <h3 style={{ marginTop: 0 }}>Affiliate</h3>
              Affiliate #{o.affiliateId} · Commission {inr(o.affiliateCommission.commissionAmount)} · {label(o.affiliateCommission.status)}
            </div>
          )}
        </div>
      </div>

      {modal === 'status' && (
        <FormModal title="Update order status" initial={{ status: o.status }} onClose={() => setModal(null)}
          fields={[{ key: 'status', label: 'Status', type: 'select', options: ORDER_STATUSES, required: true }, { key: 'courier', label: 'Courier (if shipped manually)' },
            { key: 'trackingNumber', label: 'Tracking number' }, { key: 'note', label: 'Note for history / customer email', type: 'textarea' }]}
          onSubmit={async (v) => { await call(`admin/orders/${o.id}/status`, { method: 'PUT', body: v }); setMsg({ ok: true, text: 'Status updated.' }); reload(); }} />
      )}
      {modal === 'refund' && (
        <FormModal title="Refund" submitLabel="Issue refund" initial={{ amount: n(o.totalAmount) - refunded }} onClose={() => setModal(null)}
          fields={[{ key: 'amount', label: 'Amount (₹)', type: 'number', required: true, help: o.paymentMethod === 'razorpay' ? 'Refunded to the original payment method via Razorpay.' : 'COD order: record the refund you paid manually.' },
            { key: 'reason', label: 'Reason', required: true }]}
          onSubmit={async (v) => { if (!confirm(`Refund ${inr(v.amount)}?`)) throw new Error('Cancelled.'); await call(`admin/orders/${o.id}/refund`, { body: v }); setMsg({ ok: true, text: 'Refund recorded.' }); reload(); }} />
      )}
      {modal === 'address' && (
        <FormModal title="Edit delivery address" initial={{ ...s, notes: o.notes }} onClose={() => setModal(null)}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone', required: true }, { key: 'addressLine', label: 'Address', required: true, full: true },
            { key: 'addressLine2', label: 'Address line 2' }, { key: 'landmark', label: 'Landmark' }, { key: 'city', label: 'City', required: true }, { key: 'state', label: 'State', required: true },
            { key: 'pincode', label: 'PIN code', required: true }, { key: 'notes', label: 'Internal notes', type: 'textarea' }]}
          onSubmit={async ({ notes, ...shipping }) => { await call(`admin/orders/${o.id}/details`, { method: 'PUT', body: { shipping, notes } }); reload(); }} />
      )}
    </>
  );
}
