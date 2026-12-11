'use client';
import { DataTable, PageHead, DownloadButton, cell } from '@/components/admin/kit';

export default function Customers() {
  return (
    <>
      <PageHead title="Customers"><DownloadButton path="admin/customers/export" /></PageHead>
      <DataTable endpoint="admin/customers" rowHref={(r) => `/admin/customers/${r.id}`}
        filters={[{ key: 'q', label: 'Name, email or phone' }, { key: 'status', label: 'Status', type: 'select', options: ['active', 'blocked'] }]}
        columns={[
          { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
          { key: 'orders', label: 'Orders', render: (r) => r._count?.orders ?? 0 },
          { key: 'emailVerifiedAt', label: 'Verified', render: (r) => (r.emailVerifiedAt ? '✓' : '') },
          { key: 'affiliateId', label: 'Referred by', render: (r) => (r.affiliateId ? `Affiliate #${r.affiliateId}` : '') },
          { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Joined', render: cell.date('createdAt') },
        ]} />
    </>
  );
}
