'use client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';

export default function VendorReturns() {
  return (
    <>
      <PageHead title="Returns" />
      <p className="small muted">Return requests on your items. MrsMuraari handles approval and pickup; approved returns reverse the earnings for that item.</p>
      <DataTable endpoint="vendor/returns" columns={[
        { key: 'orderId', label: 'Order #' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Status', render: cell.badge('status') },
        { key: 'resolution', label: 'Resolution' }, { key: 'createdAt', label: 'Requested', render: cell.date('createdAt') },
      ]} />
    </>
  );
}
