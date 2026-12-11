'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';

export default function Vendors() {
  const [tab, setTab] = useState<'vendors' | 'tickets'>('vendors');
  return (
    <>
      <PageHead title="Vendors" />
      <nav className="tabs"><button className={tab === 'vendors' ? 'active' : ''} onClick={() => setTab('vendors')}>Sellers</button><button className={tab === 'tickets' ? 'active' : ''} onClick={() => setTab('tickets')}>Support tickets</button></nav>
      {tab === 'vendors' ? (
        <DataTable endpoint="admin/vendors" rowHref={(r) => `/admin/vendors/${r.id}`}
          filters={[{ key: 'q', label: 'Name, email or GSTIN' }, { key: 'status', label: 'Status', type: 'select', options: ['PENDING', 'APPROVED', 'SUSPENDED', 'REJECTED'] }]}
          columns={[
            { key: 'displayName', label: 'Seller', render: (r) => <>{r.displayName}<div className="small muted">{r.legalName}</div></> },
            { key: 'email', label: 'Email' }, { key: 'gstin', label: 'GSTIN' }, { key: 'commissionPct', label: 'Commission %' },
            { key: 'kycStatus', label: 'KYC', render: cell.badge('kycStatus') }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Joined', render: cell.date('createdAt') },
          ]} />
      ) : (
        <DataTable endpoint="admin/vendors/tickets/all" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['open', 'answered', 'closed'] }]}
          actions={[{ label: 'Reply', onClick: async (r, reload) => { const m = prompt(`Reply to “${r.subject}”`); if (m) { const close = confirm('Close the ticket after replying?'); await call(`admin/vendors/tickets/${r.id}/reply`, { body: { message: m, close } }); reload(); } } }]}
          columns={[
            { key: 'subject', label: 'Subject', render: (r) => <>{r.subject}<div className="small muted">{(r.messages ?? []).slice(-1)[0]?.text?.slice(0, 140)}</div></> },
            { key: 'vendor.displayName', label: 'Seller' }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'updatedAt', label: 'Updated', render: cell.date('updatedAt') },
          ]} />
      )}
    </>
  );
}
