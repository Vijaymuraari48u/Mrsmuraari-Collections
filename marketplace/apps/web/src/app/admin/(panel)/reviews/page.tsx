'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { DataTable, PageHead, FormModal, cell } from '@/components/admin/kit';

export default function Reviews() {
  const [k, setK] = useState(0);
  const [create, setCreate] = useState(false);
  const moderate = (status: string) => (ids: number[]) => call('admin/reviews/moderate', { body: { ids, status } });
  return (
    <>
      <PageHead title="Reviews"><button className="btn" onClick={() => setCreate(true)}>+ Add review</button></PageHead>
      <DataTable endpoint="admin/reviews" reloadKey={k}
        select={{ actions: [{ label: 'Approve', run: moderate('approved') }, { label: 'Reject', run: moderate('rejected') }, { label: 'Mark pending', run: moderate('pending') }] }}
        filters={[{ key: 'q', label: 'Search text or product' }, { key: 'status', label: 'Status', type: 'select', options: ['pending', 'approved', 'rejected'] },
          { key: 'rating', label: 'Rating', type: 'select', options: ['5', '4', '3', '2', '1'] }]}
        actions={[
          { label: 'Approve', show: (r) => r.status !== 'approved', onClick: async (r, reload) => { await call('admin/reviews/moderate', { body: { ids: [r.id], status: 'approved' } }); reload(); } },
          { label: 'Reply', onClick: async (r, reload) => { const t = prompt('Public reply (leave empty to remove):', r.adminReply ?? ''); if (t !== null) { await call(`admin/reviews/${r.id}/reply`, { method: 'PUT', body: { reply: t } }); reload(); } } },
          { label: 'Delete', tone: 'danger', onClick: async (r, reload) => { if (confirm('Delete this review?')) { await call(`admin/reviews/${r.id}`, { method: 'DELETE' }); reload(); } } },
        ]}
        columns={[
          { key: 'product.name', label: 'Product', render: (r) => <><a href={`/product/${r.product?.slug}`} target="_blank" rel="noopener"><u>{r.product?.name}</u></a><div className="small muted">{r.user?.name ?? 'Admin'} {r.user?.email && `· ${r.user.email}`}</div></> },
          { key: 'rating', label: 'Rating', render: (r) => <span className="stars">{'★'.repeat(r.rating)}</span> },
          { key: 'body', label: 'Review', render: (r) => <div style={{ maxWidth: 420 }}>{r.title && <strong>{r.title}<br /></strong>}<span className="small">{String(r.body ?? '').slice(0, 220)}</span>{r.adminReply && <div className="small muted">↳ {r.adminReply}</div>}{Array.isArray(r.images) && r.images.length > 0 && <div className="small muted">{r.images.length} photo(s)</div>}</div> },
          { key: 'verifiedPurchase', label: 'Verified', render: cell.bool('verifiedPurchase') },
          { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Date', render: cell.date('createdAt') },
        ]} />
      {create && <FormModal title="Add review" onClose={() => setCreate(false)} initial={{ rating: 5, status: 'approved' }}
        fields={[{ key: 'productId', label: 'Product ID', type: 'number', required: true }, { key: 'rating', label: 'Rating (1–5)', type: 'number', required: true },
          { key: 'title', label: 'Title' }, { key: 'status', label: 'Status', type: 'select', options: ['approved', 'pending'] }, { key: 'body', label: 'Review', type: 'textarea', required: true }]}
        onSubmit={async (v) => { await call('admin/reviews', { body: v }); setK(k + 1); }} />}
    </>
  );
}
