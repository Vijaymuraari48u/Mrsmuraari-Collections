'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Crud, DataTable, PageHead, FormModal, cell, DownloadButton } from '@/components/admin/kit';

type Tab = 'redirects' | 'backlinks' | 'feeds';

export default function Seo() {
  const [tab, setTab] = useState<Tab>('redirects');
  const [bl, setBl] = useState<any>(undefined);
  const [k, setK] = useState(0);
  return (
    <>
      <nav className="tabs">{([['redirects', 'URL redirects'], ['backlinks', 'Backlinks'], ['feeds', 'Sitemap & feeds']] as Array<[Tab, string]>).map(([key, l]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{l}</button>)}</nav>
      {tab === 'redirects' && (
        <Crud title="URL redirects" endpoint="admin/content/redirects" filters={[{ key: 'q', label: 'Path contains' }]}
          fields={[{ key: 'fromPath', label: 'Old path', required: true, placeholder: '/old-page' }, { key: 'toPath', label: 'New path or URL', required: true, placeholder: '/new-page' },
            { key: 'statusCode', label: 'Type', type: 'select', options: [['301', '301 Permanent'], ['302', '302 Temporary']], numeric: true }]}
          columns={[{ key: 'fromPath', label: 'From' }, { key: 'toPath', label: 'To' }, { key: 'statusCode', label: 'Code' }, { key: 'hits', label: 'Hits' }, { key: 'createdAt', label: 'Created', render: cell.date('createdAt') }]}
          mapInitial={(r) => r} />
      )}
      {tab === 'backlinks' && (
        <>
          <PageHead title="Backlinks"><DownloadButton path="admin/marketing/backlinks/export" /><button className="btn" onClick={() => setBl(null)}>+ Add backlink</button></PageHead>
          <DataTable endpoint="admin/marketing/backlinks" reloadKey={k} filters={[{ key: 'q', label: 'Domain or URL' }, { key: 'status', label: 'Status', type: 'select', options: ['active', 'lost', 'pending', 'broken'] }]}
            actions={[
              { label: 'Check', onClick: async (r, reload) => { const x = await call<any>(`admin/marketing/backlinks/${r.id}/check`, { method: 'POST' }); alert(`Status: ${x.status ?? 'checked'}`); reload(); } },
              { label: 'Edit', onClick: (r) => setBl(r) },
              { label: 'Delete', tone: 'danger', onClick: async (r, reload) => { if (confirm('Delete?')) { await call(`admin/marketing/backlinks/${r.id}`, { method: 'DELETE' }); reload(); } } },
            ]}
            columns={[{ key: 'domain', label: 'Domain' }, { key: 'sourceUrl', label: 'Source', render: (r) => <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow"><u>{String(r.sourceUrl).slice(0, 60)}</u></a> },
              { key: 'targetUrl', label: 'Target' }, { key: 'anchorText', label: 'Anchor' }, { key: 'domainAuthority', label: 'DA' }, { key: 'relType', label: 'Rel' },
              { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'lastCheckedAt', label: 'Checked', render: cell.date('lastCheckedAt') }]} />
          {bl !== undefined && <FormModal title={bl ? 'Edit backlink' : 'Add backlink'} initial={bl} onClose={() => setBl(undefined)}
            fields={[{ key: 'sourceUrl', label: 'Source URL', required: true, full: true }, { key: 'targetUrl', label: 'Target URL', required: true, full: true }, { key: 'anchorText', label: 'Anchor text' },
              { key: 'domainAuthority', label: 'Domain authority', type: 'number' }, { key: 'relType', label: 'Rel', type: 'select', options: ['dofollow', 'nofollow', 'ugc', 'sponsored'] }, { key: 'category', label: 'Category' }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
            onSubmit={async (v) => { await call('admin/marketing/backlinks', { body: { ...v, id: bl?.id } }); setK(k + 1); }} />}
        </>
      )}
      {tab === 'feeds' && (
        <div className="card stack" style={{ padding: 16, maxWidth: 720 }}>
          <p>These URLs are the same as on the old site, so Google Search Console, Merchant Center and Pinterest keep working without changes.</p>
          {[['/sitemap.xml', 'XML sitemap (Search Console)'], ['/google-feed.xml', 'Google Merchant Center product feed'], ['/pinterest-rss.xml', 'Pinterest RSS feed']].map(([u, l]) => (
            <div key={u} className="row between"><span>{l}</span><a className="btn small outline" href={u} target="_blank" rel="noopener">{u}</a></div>
          ))}
          <p className="small muted">Per-product SEO (title, description, canonical, robots) is edited on each product&apos;s SEO tab. Category SEO is on the category form.</p>
        </div>
      )}
    </>
  );
}
