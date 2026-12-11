'use client';
import Link from 'next/link';
import { useLoad, PageHead, Kpi } from '@/components/admin/kit';
import { inr } from '@/lib/format';

export default function VendorDashboard() {
  const { data: d, error } = useLoad<any>('vendor/dashboard');
  const { data: an } = useLoad<any>('vendor/analytics', { query: { days: 30 } });
  if (error) return <div className="alert error">{error}</div>;
  if (!d) return <div className="skeleton" style={{ height: 200 }} />;
  const max = Math.max(1, ...(an?.series ?? []).map((s: any) => s.sales));
  return (
    <>
      <PageHead title="Dashboard"><Link href="/vendor/products/new" className="btn">+ Add product</Link></PageHead>
      <div className="kpis">
        <Kpi label="Orders to ship" value={<Link href="/vendor/orders?status=CONFIRMED">{d.openOrders}</Link>} />
        <Kpi label="Sales (30 days)" value={inr(d.last30Days.sales)} hint={`${d.last30Days.orders} orders`} />
        <Kpi label="Active listings" value={d.activeListings} hint={d.lowStock ? `${d.lowStock} low on stock` : undefined} />
        <Kpi label="Pending earnings" value={inr(d.finance.pending)} hint="Within return window" />
        <Kpi label="Ready for payout" value={inr(d.finance.eligible)} />
        <Kpi label="Paid to you" value={inr(d.finance.settled)} />
      </div>
      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Daily sales (30 days)</h3>
          {(an?.series ?? []).length ? (
            <div className="stack" style={{ gap: 4 }}>{an.series.map((s: any) => (
              <div key={String(s.day)} className="row small" style={{ gap: 8 }}>
                <span style={{ width: 70 }}>{String(s.day).slice(5, 10)}</span>
                <span style={{ flex: 1, background: '#EEEAF7', borderRadius: 4 }}><span style={{ display: 'block', width: `${(s.sales / max) * 100}%`, background: 'var(--brand)', height: 10, borderRadius: 4 }} /></span>
                <span style={{ width: 90, textAlign: 'right' }}>{inr(s.sales)}</span>
              </div>
            ))}</div>
          ) : <p className="muted small">No sales yet.</p>}
        </div>
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Top products</h3>
          {(an?.topProducts ?? []).map((t: any) => <div key={t.productId} className="row between small" style={{ padding: '4px 0' }}><span>{t.productName}</span><span>{t._sum.quantity} sold · {inr(t._sum.lineTotal)}</span></div>)}
          {!(an?.topProducts ?? []).length && <p className="muted small">No sales yet.</p>}
        </div>
      </div>
    </>
  );
}
