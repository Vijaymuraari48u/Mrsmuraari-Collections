'use client';
import Link from 'next/link';
import { useLoad, Kpi, PageHead, DataTable, cell } from '@/components/admin/kit';
import { inr } from '@/lib/format';

interface D {
  revenue: { today: number; last30: number; allTime: number }; orders: { today: number; last30: number; pending: number; toShip: number };
  customers: { total: number; new30: number }; products: { active: number; lowStock: number }; queues: { pendingReviews: number; pendingVendors: number; pendingWithdrawals: number };
  daily: Array<{ day: string; orders: number; revenue: number }>;
}

export default function Dashboard() {
  const { data: d, error } = useLoad<D>('admin/dashboard');
  if (error) return <div className="alert error">{error}</div>;
  if (!d) return <div className="skeleton" style={{ height: 300 }} />;
  const max = Math.max(1, ...d.daily.map((x) => x.revenue));
  return (
    <>
      <PageHead title="Dashboard" />
      <div className="kpis">
        <Kpi label="Revenue today" value={inr(d.revenue.today)} hint={`${d.orders.today} paid orders`} />
        <Kpi label="Revenue (30 days)" value={inr(d.revenue.last30)} hint={`${d.orders.last30} paid orders`} />
        <Kpi label="All-time revenue" value={inr(d.revenue.allTime)} />
        <Kpi label="Pending orders" value={<Link href="/admin/orders?status=PENDING">{d.orders.pending}</Link>} />
        <Kpi label="Ready to ship" value={<Link href="/admin/shipping">{d.orders.toShip}</Link>} />
        <Kpi label="Customers" value={d.customers.total.toLocaleString('en-IN')} hint={`+${d.customers.new30} in 30 days`} />
        <Kpi label="Active products" value={d.products.active.toLocaleString('en-IN')} hint={`${d.products.lowStock} low on stock`} />
        <Kpi label="Waiting for you" value={d.queues.pendingReviews + d.queues.pendingVendors + d.queues.pendingWithdrawals}
          hint={<><Link href="/admin/reviews">{d.queues.pendingReviews} reviews</Link> · <Link href="/admin/vendors">{d.queues.pendingVendors} vendors</Link> · <Link href="/admin/affiliates">{d.queues.pendingWithdrawals} payouts</Link></>} />
      </div>
      <div className="card" style={{ padding: 16, marginBottom: 20 }}>
        <h3 style={{ marginTop: 0 }}>Last 30 days</h3>
        <div role="img" aria-label="Daily revenue for the last 30 days" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 160 }}>
          {d.daily.map((x) => (
            <div key={x.day} title={`${new Date(x.day).toLocaleDateString('en-IN')}: ${inr(x.revenue)} · ${x.orders} orders`}
              style={{ flex: 1, background: 'var(--brand)', opacity: 0.85, borderRadius: '3px 3px 0 0', height: `${Math.max(2, (x.revenue / max) * 100)}%` }} />
          ))}
        </div>
        {!d.daily.length && <p className="muted">No orders in the last 30 days.</p>}
      </div>
      <h3>Recent orders</h3>
      <DataTable endpoint="admin/orders" extraQuery={{ pageSize: 10 }} rowHref={(r) => `/admin/orders/${r.id}`} columns={[
        { key: 'orderNumber', label: 'Order' }, { key: 'customer', label: 'Customer', render: (r) => r.user?.name ?? r.guestName ?? r.guestEmail },
        { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'paymentStatus', label: 'Payment', render: cell.badge('paymentStatus') },
        { key: 'totalAmount', label: 'Total', render: cell.money('totalAmount'), align: 'right' }, { key: 'createdAt', label: 'Date', render: cell.date('createdAt') },
      ]} />
    </>
  );
}
