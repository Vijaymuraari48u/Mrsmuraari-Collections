'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Crud, useLoad, Field } from '@/components/admin/kit';

export default function Categories() {
  const { data: all, reload } = useLoad<Array<{ id: number; name: string; parentId: number | null }>>('admin/catalog/categories');
  const [k] = useState(0);
  const parents = (all ?? []).filter((c) => !c.parentId).map((c) => [String(c.id), c.name] as [string, string]);
  const nameOf = (id: number | null) => (all ?? []).find((c) => c.id === id)?.name ?? '—';
  const fields: Field[] = [
    { key: 'name', label: 'Name', required: true }, { key: 'slug', label: 'URL slug', help: 'Changing it adds a redirect from the old /shop/category URL.' },
    { key: 'parentId', label: 'Parent category', type: 'select', options: parents, numeric: true },
    { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive'] },
    { key: 'sortOrder', label: 'Sort order', type: 'number' }, { key: 'image', label: 'Image (file name or URL)' },
    { key: 'showInNav', label: 'Show in menu', type: 'checkbox' }, { key: 'includeInSitemap', label: 'Include in sitemap', type: 'checkbox' },
    { key: 'description', label: 'Description', type: 'textarea' }, { key: 'seo', label: 'SEO (JSON: seoTitle, metaDescription, …)', type: 'json' },
  ];
  return (
    <Crud key={k} title="Categories" endpoint="admin/catalog/categories" fields={fields}
      extraActions={[{ label: 'Move products', onClick: async (r) => {
        const target = prompt(`Move all products from “${r.name}” to which category ID?\n${(all ?? []).filter((c) => c.id !== r.id).map((c) => `${c.id}: ${c.name}`).join('\n')}`);
        if (target && /^\d+$/.test(target)) { const res = await call<{ moved: number }>(`admin/catalog/categories/${r.id}/move-products`, { body: { targetId: Number(target) } }); alert(`${res.moved} products moved.`); reload(); }
      } }]}
      columns={[
        { key: 'name', label: 'Name', render: (r) => <>{r.parentId ? '— ' : ''}{r.name}<div className="small muted">/{r.slug}</div></> },
        { key: 'parentId', label: 'Parent', render: (r) => nameOf(r.parentId) },
        { key: 'products', label: 'Products', render: (r) => r._count?.products ?? 0 },
        { key: 'status', label: 'Status' }, { key: 'sortOrder', label: 'Order' }, { key: 'showInNav', label: 'In menu' },
      ]} />
  );
}
