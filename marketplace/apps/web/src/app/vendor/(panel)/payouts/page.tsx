'use client';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHead, Kpi, cell, useLoad } from '@/components/admin/kit';
import { date, inr } from '@/lib/format';

export default function VendorPayouts() {
  const [tab, setTab] = useState<'earnings' | 'payouts'>('earnings');
  const { data: d } = useLoad<any>('vendor/dashboard');
  const { data: me } = useLoad<any>('vendor/me');
  return (
    <>
      <PageHead title="Earnings & payouts" />
      {d && <div className="kpis">
        <Kpi label="Gross sales" value={inr(d.finance.grossSales)} /><Kpi label="Commission" value={inr(d.finance.commissionPaid)} hint={me ? `${Number(me.commissionPct)}% rate` : undefined} />
        <Kpi label="Pending" value={inr(d.finance.pending)} hint="Within return window" /><Kpi label="Ready for payout" value={inr(d.finance.eligible)} /><Kpi label="Paid to you" value={inr(d.finance.settled)} />
      </div>}
      {me && me.kycStatus !== 'verified' && <div className="alert info">Payouts start once your KYC is verified. <Link href="/vendor/profile"><u>Upload documents and bank details</u></Link>.</div>}
      <nav className="tabs"><button className={tab === 'earnings' ? 'active' : ''} onClick={() => setTab('earnings')}>Earnings per item</button><button className={tab === 'payouts' ? 'active' : ''} onClick={() => setTab('payouts')}>Payouts</button></nav>
      {tab === 'earnings' ? (
        <DataTable endpoint="vendor/commissions" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'eligible', 'settled', 'reversed'] }]} columns={[
          { key: 'order', label: 'Order', render: (r) => <>{r.orderItem?.order?.orderNumber}<div className="small muted">{r.orderItem?.quantity} × {r.orderItem?.productName}</div></> },
          { key: 'itemValue', label: 'Sale', render: cell.money('itemValue') }, { key: 'commission', label: 'Commission', render: (r) => <>{inr(r.commission)}<div className="small muted">{Number(r.commissionPct)}%</div></> },
          { key: 'tax', label: 'GST + TCS', render: (r) => inr(Number(r.commissionTax ?? 0) + Number(r.tcs ?? 0)) }, { key: 'netPayable', label: 'You earn', render: cell.money('netPayable') },
          { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Date', render: cell.date('createdAt') },
        ]} />
      ) : (
        <DataTable endpoint="vendor/settlements" columns={[
          { key: 'period', label: 'Period', render: (r) => `${date(r.periodStart)} – ${date(r.periodEnd)}` }, { key: 'grossSales', label: 'Sales', render: cell.money('grossSales') },
          { key: 'commission', label: 'Commission', render: cell.money('commission') }, { key: 'taxes', label: 'Taxes', render: cell.money('taxes') },
          { key: 'netPayout', label: 'Payout', render: cell.money('netPayout') }, { key: 'status', label: 'Status', render: cell.badge('status') },
          { key: 'reference', label: 'Bank reference', render: (r) => r.reference ? <>{r.reference}<div className="small muted">{date(r.paidAt)}</div></> : '—' },
        ]} />
      )}
    </>
  );
}
