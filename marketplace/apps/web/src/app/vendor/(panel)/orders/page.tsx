'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { DataTable, PageHead, cell } from '@/components/admin/kit';
import { inr } from '@/lib/format';

function Orders() {
  const status = useSearchParams().get('status') ?? undefined;
  return (
    <>
      <PageHead title="Orders" />
      <DataTable endpoint="vendor/orders" rowHref={(r) => `/vendor/orders/${r.id}`} extraQuery={status ? { status } : undefined}
        filters={[{ key: 'status', label: 'Status', type: 'select', options: ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED'] }]}
        columns={[
          { key: 'order.orderNumber', label: 'Order', render: (r) => <><strong>{r.order?.orderNumber}</strong><div className="small muted">{r.order?.paymentMethod === 'cod' ? 'Cash on delivery' : 'Prepaid'}</div></> },
          { key: 'items', label: 'Items', render: (r) => <span className="small">{(r.items ?? []).map((i: any) => `${i.quantity} × ${i.productName}${i.size ? ` (${i.size})` : ''}`).join(', ')}</span> },
          { key: 'subtotal', label: 'Value', render: (r) => inr(r.subtotal) },
          { key: 'status', label: 'Status', render: cell.badge('status') },
          { key: 'createdAt', label: 'Placed', render: cell.date('createdAt') },
        ]} />
    </>
  );
}
export default function Page() { return <Suspense><Orders /></Suspense>; }
