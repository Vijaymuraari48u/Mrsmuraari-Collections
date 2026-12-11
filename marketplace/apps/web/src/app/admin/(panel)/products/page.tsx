'use client';
import Link from 'next/link';
import { call } from '@/lib/client';
import { DataTable, PageHead, cell, DownloadButton, useLoad } from '@/components/admin/kit';
import { PRODUCT_STATUSES } from '@/lib/constants';

export default function Products() {
  const { data: cats } = useLoad<Array<{ id: number; name: string }>>('admin/catalog/categories');
  const bulk = (action: string) => async (ids: number[]) => {
    if (action === 'delete' && !confirm('Delete selected products? Products with orders are archived instead.')) return;
    await call('admin/catalog/products/bulk', { body: { ids, action } });
  };
  return (
    <>
      <PageHead title="Products">
        <DownloadButton path="admin/catalog/export" />
        <Link href="/admin/import" className="btn small outline">Import</Link>
        <Link href="/admin/products/new" className="btn">+ New product</Link>
      </PageHead>
      <DataTable endpoint="admin/catalog/products" rowHref={(r) => `/admin/products/${r.id}`}
        select={{ actions: [
          { label: 'Activate', run: bulk('activate') }, { label: 'Deactivate', run: bulk('deactivate') }, { label: 'Feature', run: bulk('feature') },
          { label: 'Unfeature', run: bulk('unfeature') }, { label: 'Archive', run: bulk('archive') }, { label: 'Delete', run: bulk('delete') },
        ] }}
        filters={[{ key: 'q', label: 'Name or SKU' }, { key: 'status', label: 'Status', type: 'select', options: PRODUCT_STATUSES },
          { key: 'categoryId', label: 'Category', type: 'select', options: (cats ?? []).map((c) => [String(c.id), c.name] as [string, string]) }]}
        actions={[{ label: 'Duplicate', onClick: async (r, reload) => { await call(`admin/catalog/products/${r.id}/duplicate`, { method: 'POST' }); reload(); } }]}
        columns={[
          { key: 'name', label: 'Product', render: (r) => <>{r.name}{r.isFeatured && <span className="badge" style={{ marginLeft: 6 }}>Featured</span>}<div className="small muted">#{r.id} · /{r.slug}</div></> },
          { key: 'category.name', label: 'Category' },
          { key: 'priceFrom', label: 'Price', render: cell.money('priceFrom'), align: 'right' },
          { key: 'inStock', label: 'Stock', render: (r) => (r.inStock ? <span className="badge ok">In stock</span> : <span className="badge bad">Out</span>) },
          { key: 'counts', label: 'Variants / offers', render: (r) => `${r._count?.variants ?? 0} / ${r._count?.offers ?? 0}` },
          { key: 'status', label: 'Status', render: cell.badge('status') },
          { key: 'updatedAt', label: 'Updated', render: cell.date('updatedAt') },
        ]} />
    </>
  );
}
