'use client';
import Link from 'next/link';
import { call } from '@/lib/client';
import { DataTable, PageHead, cell } from '@/components/admin/kit';
import { label } from '@/lib/format';

export default function VendorProducts() {
  return (
    <>
      <PageHead title="Products & stock"><Link href="/vendor/products/sell" className="btn small outline">Sell an existing product</Link><Link href="/vendor/import" className="btn small outline">Bulk upload</Link><Link href="/vendor/products/new" className="btn">+ Add product</Link></PageHead>
      <p className="small muted">New products and listings are reviewed by MrsMuraari before they go live. Price and stock changes apply immediately.</p>
      <DataTable endpoint="vendor/products" filters={[{ key: 'q', label: 'Product name' }]}
        actions={[
          { label: 'Edit product', show: (r) => r.product?.createdByVendor === r.vendorId, onClick: (r) => { window.location.href = `/vendor/products/${r.productId}`; } },
          { label: 'Price', onClick: async (r, reload) => {
            const mrp = prompt('MRP (₹)', String(r.mrp)); if (mrp === null) return;
            const price = prompt('Selling price (₹)', String(r.price)); if (price === null) return;
            await call(`vendor/offers/${r.id}`, { method: 'PUT', body: { mrp: Number(mrp), price: Number(price) } }); reload();
          } },
          { label: 'Stock', onClick: async (r, reload) => { const s = prompt('Units in stock', String(r.stock)); if (s !== null && /^\d+$/.test(s)) { await call(`vendor/offers/${r.id}`, { method: 'PUT', body: { stock: Number(s) } }); reload(); } } },
          { label: 'Pause', show: (r) => r.isActive, onClick: async (r, reload) => { await call(`vendor/offers/${r.id}`, { method: 'PUT', body: { isActive: false } }); reload(); } },
          { label: 'Resume', show: (r) => !r.isActive, onClick: async (r, reload) => { await call(`vendor/offers/${r.id}`, { method: 'PUT', body: { isActive: true } }); reload(); } },
        ]}
        columns={[
          { key: 'image', label: '', render: (r) => (r.product?.image ? <img src={r.product.image} alt="" width={36} height={46} style={{ objectFit: 'cover', borderRadius: 4 }} /> : null) },
          { key: 'product.name', label: 'Product', render: (r) => <>{r.product?.name}<div className="small muted">{[r.variant?.sku, r.variant?.size, r.variant?.color].filter(Boolean).join(' · ')}</div></> },
          { key: 'price', label: 'Price', render: (r) => <>{cell.money('price')(r)}<div className="small muted">MRP {cell.money('mrp')(r)}</div></> },
          { key: 'stock', label: 'Stock', render: (r) => (r.stock <= 5 ? <span className="badge warn">{r.stock}</span> : r.stock) },
          { key: 'approvalStatus', label: 'Review', render: cell.badge('approvalStatus') },
          { key: 'product.status', label: 'Product', render: (r) => label(r.product?.status ?? '') },
          { key: 'isActive', label: 'Selling', render: (r) => (r.isActive ? <span className="badge ok">Live</span> : <span className="badge">Paused</span>) },
        ]} />
    </>
  );
}
