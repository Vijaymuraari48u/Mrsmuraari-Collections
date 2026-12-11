'use client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';
import { inr, label } from '@/lib/format';

const NOTE: Record<string, string> = { pending: 'Waiting for delivery', verified: 'Delivered — commission confirmed', returned: 'Returned — no commission', cancelled: 'Cancelled — no commission', rejected: 'Not eligible' };

export default function AffiliateOrders() {
  return (
    <>
      <PageHead title="My orders" />
      <p className="small muted">Orders placed with your code or through your link. Customer contact details are kept private.</p>
      <DataTable endpoint="affiliate/orders" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'verified', 'returned', 'cancelled', 'rejected'] }]}
        columns={[
          { key: 'orderRef', label: 'Order', render: (r) => <><strong>{r.orderRef}</strong><div className="small muted">{r.customerName ? r.customerName.split(' ')[0] : ''}</div></> },
          { key: 'lines', label: 'Items', render: (r) => <span className="small">{(Array.isArray(r.lines) ? r.lines : []).map((l: any) => `${l.quantity} × ${l.name}`).join(', ')}</span> },
          { key: 'eligibleValue', label: 'Order value', render: (r) => <>{inr(r.originalValue)}{Number(r.discountAmount) > 0 && <div className="small muted">−{inr(r.discountAmount)} discount</div>}</> },
          { key: 'commissionAmount', label: 'Your commission', render: (r) => <>{inr(r.commissionAmount)}<div className="small muted">{Number(r.commissionPct)}%</div></> },
          { key: 'status', label: 'Status', render: (r) => <>{cell.badge('status')(r)}<div className="small muted">{NOTE[r.status] ?? label(r.status)}</div></> },
          { key: 'orderDate', label: 'Date', render: cell.date('orderDate') },
        ]} />
    </>
  );
}
