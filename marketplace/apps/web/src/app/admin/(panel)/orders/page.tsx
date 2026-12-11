'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo } from 'react';
import { DataTable, PageHead, cell, DownloadButton } from '@/components/admin/kit';

import { ORDER_STATUSES, PAYMENT_STATUSES as PAYMENT } from '@/lib/constants';

function Orders() {
  const sp = useSearchParams();
  const extra = useMemo(() => (sp.get('status') ? { status: sp.get('status') } : undefined), [sp]);
  return (
    <>
      <PageHead title="Orders"><DownloadButton path="admin/orders/export" query={extra as Record<string, string> | undefined} /></PageHead>
      <DataTable endpoint="admin/orders" extraQuery={extra} rowHref={(r) => `/admin/orders/${r.id}`}
        filters={[{ key: 'q', label: 'Search (order, name, email, phone)' }, { key: 'status', label: 'Status', type: 'select', options: ORDER_STATUSES },
          { key: 'paymentStatus', label: 'Payment', type: 'select', options: PAYMENT }, { key: 'paymentMethod', label: 'Method', type: 'select', options: [['cod', 'COD'], ['razorpay', 'Razorpay']] },
          { key: 'from', label: 'From', type: 'date' }, { key: 'to', label: 'To', type: 'date' }]}
        columns={[
          { key: 'orderNumber', label: 'Order' },
          { key: 'customer', label: 'Customer', render: (r) => <>{r.user?.name ?? r.guestName ?? '—'}<div className="small muted">{r.user?.email ?? r.guestEmail}</div></> },
          { key: 'items', label: 'Items', render: (r) => r._count?.items },
          { key: 'sellers', label: 'Fulfilment', render: (r) => [...new Set((r.groups ?? []).map((g: { sellerType: string }) => g.sellerType))].join(', ') || '—' },
          { key: 'status', label: 'Status', render: cell.badge('status') },
          { key: 'paymentStatus', label: 'Payment', render: (r) => <>{cell.badge('paymentStatus')(r)} <span className="small muted">{r.paymentMethod}</span></> },
          { key: 'totalAmount', label: 'Total', render: cell.money('totalAmount'), align: 'right' },
          { key: 'createdAt', label: 'Date', render: cell.date('createdAt') },
        ]} />
    </>
  );
}
export default function Page() { return <Suspense><Orders /></Suspense>; }
