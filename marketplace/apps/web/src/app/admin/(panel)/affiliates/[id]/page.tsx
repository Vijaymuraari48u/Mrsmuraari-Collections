'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { call } from '@/lib/client';
import { useLoad, PageHead, Kpi, FormModal, DataTable, cell } from '@/components/admin/kit';
import { inr, label, statusTone } from '@/lib/format';

export default function Affiliate() {
  const { id } = useParams<{ id: string }>();
  const { data: a, error, reload } = useLoad<any>(`admin/affiliates/${id}`);
  const [edit, setEdit] = useState(false);
  if (error) return <div className="alert error">{error}</div>;
  if (!a) return <div className="skeleton" style={{ height: 200 }} />;
  const s = a.summary;
  return (
    <>
      <PageHead title={a.name}><span className={`badge ${statusTone(a.status)}`}>{label(a.status)}</span><button className="btn small outline" onClick={() => setEdit(true)}>Edit</button></PageHead>
      <div className="kpis">
        <Kpi label="Commission rate" value={`${a.rate}%`} hint={a.customPct != null ? 'Custom rate' : `Package: ${a.packageKey}`} />
        <Kpi label="Orders" value={s.orders} hint={`${s.lostCount} lost`} /><Kpi label="Sales" value={inr(s.sales)} />
        <Kpi label="Awaiting delivery" value={inr(s.awaiting)} /><Kpi label="Waiting period" value={inr(s.waiting)} /><Kpi label="Available" value={inr(s.available)} /><Kpi label="Paid out" value={inr(s.paid)} />
      </div>
      <div className="card small" style={{ padding: 16, marginBottom: 16 }}>
        Coupon / referral code: <code>{a.couponCode}</code> · Referral link: <code>{typeof window !== 'undefined' ? window.location.origin : ''}/?ref={a.couponCode}</code><br />
        {a.email} · {a.phone} · {a.socialLink}<br />Payout: {a.payoutMethod === 'upi' ? `UPI ${a.upiId ?? ''}` : `${a.bankHolder ?? ''} ${a.bankAccount ?? ''} ${a.bankIfsc ?? ''}`} · PAN {a.pan ?? '—'}
      </div>
      <h3>Commissions</h3>
      <DataTable endpoint="admin/affiliates/commissions" extraQuery={{ affiliateId: a.id }} columns={[
        { key: 'orderRef', label: 'Order' }, { key: 'customerName', label: 'Customer' }, { key: 'eligibleValue', label: 'Value', render: cell.money('eligibleValue') },
        { key: 'commissionAmount', label: 'Commission', render: cell.money('commissionAmount') }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'orderDate', label: 'Date', render: cell.date('orderDate') },
      ]} />
      {edit && <FormModal title="Edit affiliate" initial={{ ...a, customPct: a.customPct != null ? Number(a.customPct) : '' }} onClose={() => setEdit(false)}
        fields={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'approved', 'suspended', 'rejected'] }, { key: 'packageKey', label: 'Package key' },
          { key: 'customPct', label: 'Custom commission % (blank = package rate)', type: 'number' }, { key: 'couponCode', label: 'Coupon code' }]}
        onSubmit={async (v) => { await call(`admin/affiliates/${a.id}`, { method: 'PUT', body: v }); reload(); }} />}
    </>
  );
}
