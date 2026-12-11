'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Crud, DataTable, PageHead } from '@/components/admin/kit';

export default function Brands() {
  const [k, setK] = useState(0);
  const [opt, setOpt] = useState({ type: 'size', value: '', hexCode: '' });
  return (
    <div className="stack" style={{ gap: 32 }}>
      <div>
        <Crud title="Brands" endpoint="admin/catalog/brands" canDelete={false}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'logo', label: 'Logo (file name or URL)' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]}
          columns={[{ key: 'name', label: 'Brand' }, { key: 'slug', label: 'Slug' }, { key: 'products', label: 'Products', render: (r) => r._count?.products ?? 0 }, { key: 'isActive', label: 'Active' }]} />
      </div>
      <div>
        <PageHead title="Sizes & colours" />
        <form className="row" style={{ marginBottom: 12 }} onSubmit={async (e) => { e.preventDefault(); await call('admin/catalog/attribute-options', { body: { ...opt, hexCode: opt.hexCode || undefined } }); setOpt({ ...opt, value: '', hexCode: '' }); setK(k + 1); }}>
          <select value={opt.type} onChange={(e) => setOpt({ ...opt, type: e.target.value })} style={{ width: 120 }}><option value="size">Size</option><option value="color">Colour</option></select>
          <input required placeholder="Value" value={opt.value} onChange={(e) => setOpt({ ...opt, value: e.target.value })} style={{ width: 180 }} />
          {opt.type === 'color' && <input type="color" value={opt.hexCode || '#000000'} onChange={(e) => setOpt({ ...opt, hexCode: e.target.value })} style={{ width: 60 }} />}
          <button className="btn small">Add</button>
        </form>
        <DataTable endpoint="catalog/attribute-options" reloadKey={k}
          actions={[{ label: 'Delete', tone: 'danger', onClick: async (r, reload) => { if (confirm('Delete this option?')) { await call(`admin/catalog/attribute-options/${r.id}`, { method: 'DELETE' }); reload(); } } }]}
          columns={[{ key: 'type', label: 'Type' }, { key: 'value', label: 'Value' }, { key: 'hexCode', label: 'Colour', render: (r) => r.hexCode ? <span style={{ display: 'inline-block', width: 18, height: 18, borderRadius: 4, background: r.hexCode, border: '1px solid #ccc' }} /> : '—' }]} />
      </div>
    </div>
  );
}
