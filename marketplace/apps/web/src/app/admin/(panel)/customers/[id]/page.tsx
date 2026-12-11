'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, Kpi, FormModal } from '@/components/admin/kit';
import { date, inr, label, statusTone } from '@/lib/format';

export default function Customer() {
  const { id } = useParams<{ id: string }>();
  const { data: u, error, reload } = useLoad<any>(`admin/customers/${id}`);
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <div className="alert error">{error}</div>;
  if (!u) return <div className="skeleton" style={{ height: 200 }} />;
  const toggle = async () => {
    const next = u.status === 'blocked' ? 'active' : 'blocked';
    if (!confirm(`${next === 'blocked' ? 'Block' : 'Unblock'} this customer?`)) return;
    try { await call(`admin/customers/${u.id}`, { method: 'PUT', body: { status: next } }); reload(); } catch (e) { setMsg(errMsg(e)); }
  };
  return (
    <>
      <PageHead title={u.name}>
        <span className={`badge ${statusTone(u.status)}`}>{label(u.status)}</span>
        <button className="btn small outline" onClick={() => setEdit(true)}>Edit</button>
        <button className="btn small ghost" onClick={toggle}>{u.status === 'blocked' ? 'Unblock' : 'Block'}</button>
      </PageHead>
      {msg && <div className="alert error">{msg}</div>}
      <div className="kpis">
        <Kpi label="Lifetime value" value={inr(u.lifetimeValue)} /><Kpi label="Orders" value={u.orderCount} /><Kpi label="Joined" value={date(u.createdAt)} />
        <Kpi label="Referred by" value={u.affiliate ? <Link href={`/admin/affiliates/${u.affiliate.id}`}>{u.affiliate.name}</Link> : '—'} />
      </div>
      <div className="two-col">
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Orders</h3>
          <table className="t"><thead><tr><th>Order</th><th>Status</th><th>Payment</th><th>Total</th><th>Date</th></tr></thead>
            <tbody>{u.orders.map((o: any) => <tr key={o.id}><td><Link href={`/admin/orders/${o.id}`}><u>{o.orderNumber}</u></Link></td><td><span className={`badge ${statusTone(o.status)}`}>{label(o.status)}</span></td><td>{label(o.paymentStatus)}</td><td>{inr(o.totalAmount)}</td><td>{date(o.createdAt)}</td></tr>)}</tbody></table>
        </div>
        <div className="stack">
          <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Contact</h3>{u.email} {u.emailVerifiedAt ? <span className="badge ok">Verified</span> : <span className="badge warn">Unverified</span>}<br />{u.phone ?? '—'}</div>
          <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Addresses</h3>{u.addresses.map((a: any) => <p key={a.id}>{a.recipientName}<br />{[a.addressLine, a.city, a.state, a.pincode].filter(Boolean).join(', ')}<br />{a.phone}</p>)}{!u.addresses.length && 'None saved.'}</div>
        </div>
      </div>
      {edit && <FormModal title="Edit customer" initial={u} onClose={() => setEdit(false)} fields={[{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone' }]}
        onSubmit={async (v) => { await call(`admin/customers/${u.id}`, { method: 'PUT', body: v }); reload(); }} />}
    </>
  );
}
