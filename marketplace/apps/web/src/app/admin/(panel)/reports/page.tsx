'use client';
import { useState } from 'react';
import { useLoad, PageHead, DataTable, cell } from '@/components/admin/kit';
import { inr } from '@/lib/format';

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Reports() {
  const [range, setRange] = useState({ from: iso(new Date(Date.now() - 30 * 86400_000)), to: iso(new Date()), group: 'day' });
  const [applied, setApplied] = useState(range);
  const { data: sales } = useLoad<any[]>('admin/reports/sales', { query: applied });
  const totals = (sales ?? []).reduce((t, r) => ({ orders: t.orders + r.orders, gross: t.gross + r.gross, discount: t.discount + r.discount, cancelled: t.cancelled + r.cancelled }), { orders: 0, gross: 0, discount: 0, cancelled: 0 });
  return (
    <>
      <PageHead title="Reports" />
      <form className="row" style={{ marginBottom: 12, flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setApplied(range); }}>
        <div><label className="small">From</label><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
        <div><label className="small">To</label><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
        <div><label className="small">Group by</label><select value={range.group} onChange={(e) => setRange({ ...range, group: e.target.value })}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></div>
        <button className="btn small">Run</button>
      </form>
      <div className="kpis"><div className="kpi"><div className="l">Orders</div><div className="v">{totals.orders}</div></div><div className="kpi"><div className="l">Gross sales</div><div className="v">{inr(totals.gross)}</div></div>
        <div className="kpi"><div className="l">Discounts</div><div className="v">{inr(totals.discount)}</div></div><div className="kpi"><div className="l">Cancelled/returned</div><div className="v">{totals.cancelled}</div></div></div>
      <h3>Sales</h3>
      <DataTable endpoint="admin/reports/sales" extraQuery={applied} columns={[{ key: 'period', label: 'Period', render: (r) => String(r.period).slice(0, 10) }, { key: 'orders', label: 'Orders' }, { key: 'gross', label: 'Gross', render: cell.money('gross') },
        { key: 'discount', label: 'Discount', render: cell.money('discount') }, { key: 'shipping', label: 'Shipping', render: cell.money('shipping') }, { key: 'tax', label: 'Tax', render: cell.money('tax') }, { key: 'cancelled', label: 'Cancelled' }]} />
      <div className="grid grid-2" style={{ marginTop: 20 }}>
        <div><h3>Top products</h3><DataTable endpoint="admin/reports/products" extraQuery={{ from: applied.from, to: applied.to }} columns={[{ key: 'name', label: 'Product', render: (r) => <a href={`/admin/products/${r.productId}`}><u>{r.name}</u></a> }, { key: 'units', label: 'Units' }, { key: 'revenue', label: 'Revenue', render: cell.money('revenue') }]} /></div>
        <div><h3>By seller</h3><DataTable endpoint="admin/reports/sellers" extraQuery={{ from: applied.from, to: applied.to }} columns={[{ key: 'sellerType', label: 'Type' }, { key: 'seller', label: 'Seller', render: (r) => r.vendorId ? `Vendor #${r.vendorId}` : r.supplierId ? `Supplier #${r.supplierId}` : 'MrsMuraari' }, { key: 'orders', label: 'Orders' }, { key: 'revenue', label: 'Revenue', render: cell.money('revenue') }]} /></div>
      </div>
    </>
  );
}
