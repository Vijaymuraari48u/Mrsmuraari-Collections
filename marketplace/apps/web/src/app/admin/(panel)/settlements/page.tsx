'use client';
import { call } from '@/lib/client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';
import { date } from '@/lib/format';

export default function Settlements() {
  return (
    <>
      <PageHead title="Vendor settlements" />
      <DataTable endpoint="admin/vendors/settlements/all" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['draft', 'approved', 'paid'] }]}
        actions={[
          { label: 'Approve', show: (r) => r.status === 'draft', onClick: async (r, reload) => { await call(`admin/vendors/settlements/${r.id}/approve`, { method: 'POST' }); reload(); } },
          { label: 'Mark paid', show: (r) => r.status === 'approved', onClick: async (r, reload) => { const ref = prompt('Bank/UTR reference'); if (ref) { await call(`admin/vendors/settlements/${r.id}/paid`, { body: { reference: ref } }); reload(); } } },
        ]}
        columns={[
          { key: 'vendor.displayName', label: 'Seller', render: (r) => <a href={`/admin/vendors/${r.vendorId}`}><u>{r.vendor?.displayName}</u></a> },
          { key: 'period', label: 'Period', render: (r) => `${date(r.periodStart)} – ${date(r.periodEnd)}` },
          { key: 'grossSales', label: 'Gross', render: cell.money('grossSales') }, { key: 'commission', label: 'Commission', render: cell.money('commission') },
          { key: 'netPayout', label: 'Net payout', render: cell.money('netPayout') }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'reference', label: 'Reference' },
        ]} />
    </>
  );
}
