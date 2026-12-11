'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Crud, DataTable, cell, DownloadButton } from '@/components/admin/kit';

type Tab = 'blogs' | 'announcements' | 'inquiries';

export default function Content() {
  const [tab, setTab] = useState<Tab>('blogs');
  return (
    <>
      <nav className="tabs">{([['blogs', 'Blog'], ['announcements', 'Announcement bar'], ['inquiries', 'Contact enquiries']] as Array<[Tab, string]>).map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab === 'blogs' && (
        <Crud title="Blog posts" endpoint="admin/content/blogs" fetchOnEdit toolbar={<DownloadButton path="admin/content/blogs/export" />}
          filters={[{ key: 'q', label: 'Title' }, { key: 'status', label: 'Status', type: 'select', options: ['Draft', 'Published'] }]}
          fields={[{ key: 'title', label: 'Title', required: true }, { key: 'slug', label: 'URL slug', help: 'Changing it adds a redirect from the old URL.' },
            { key: 'status', label: 'Status', type: 'select', options: ['Draft', 'Published'], required: true }, { key: 'category', label: 'Category' },
            { key: 'authorName', label: 'Author' }, { key: 'featuredImage', label: 'Featured image (file name or URL)' }, { key: 'isFeatured', label: 'Featured', type: 'checkbox' },
            { key: 'tags', label: 'Tags (comma separated)' }, { key: 'excerpt', label: 'Excerpt', type: 'textarea' }, { key: 'content', label: 'Content (HTML)', type: 'html', required: true },
            { key: 'seoTitle', label: 'SEO title' }, { key: 'metaDescription', label: 'Meta description', type: 'textarea' }]}
          columns={[{ key: 'title', label: 'Title', render: (r) => <>{r.title}<div className="small muted">/blog/{r.slug}</div></> }, { key: 'category', label: 'Category' },
            { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'viewsCount', label: 'Views' }, { key: 'publishedAt', label: 'Published', render: cell.date('publishedAt') }]} />
      )}
      {tab === 'announcements' && (
        <Crud title="Announcement bar messages" endpoint="admin/content/announcements"
          extraActions={[{ label: 'Toggle', onClick: async (r, reload) => { await call(`admin/content/announcements/${r.id}/toggle`, { method: 'POST' }); reload(); } }]}
          fields={[{ key: 'campaignName', label: 'Campaign name', required: true }, { key: 'messageText', label: 'Message', required: true, full: true },
            { key: 'linkUrl', label: 'Link URL' }, { key: 'openNewTab', label: 'Open link in new tab', type: 'checkbox' }, { key: 'priority', label: 'Priority (lower shows first)', type: 'number' },
            { key: 'startAt', label: 'Start', type: 'datetime' }, { key: 'endAt', label: 'End', type: 'datetime' }, { key: 'isActive', label: 'Active', type: 'checkbox' }]}
          columns={[{ key: 'campaignName', label: 'Campaign' }, { key: 'messageText', label: 'Message' }, { key: 'priority', label: 'Priority' },
            { key: 'startAt', label: 'Start', render: cell.date('startAt') }, { key: 'endAt', label: 'End', render: cell.date('endAt') }, { key: 'isActive', label: 'Active', render: cell.bool('isActive') }]} />
      )}
      {tab === 'inquiries' && (
        <DataTable endpoint="admin/content/inquiries" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['new', 'read', 'replied', 'closed'] }]}
          actions={[
            { label: 'Reply by email', onClick: async (r, reload) => { window.location.href = `mailto:${r.email}?subject=${encodeURIComponent(`Re: ${r.subject}`)}`; await call(`admin/content/inquiries/${r.id}`, { method: 'PUT', body: { status: 'replied' } }); reload(); } },
            { label: 'Mark read', show: (r) => r.status === 'new', onClick: async (r, reload) => { await call(`admin/content/inquiries/${r.id}`, { method: 'PUT', body: { status: 'read' } }); reload(); } },
            { label: 'Close', show: (r) => r.status !== 'closed', onClick: async (r, reload) => { await call(`admin/content/inquiries/${r.id}`, { method: 'PUT', body: { status: 'closed' } }); reload(); } },
            { label: 'Delete', tone: 'danger', onClick: async (r, reload) => { if (confirm('Delete this enquiry?')) { await call(`admin/content/inquiries/${r.id}`, { method: 'DELETE' }); reload(); } } },
          ]}
          columns={[{ key: 'name', label: 'From', render: (r) => <>{r.name}<div className="small muted">{r.email}</div></> }, { key: 'subject', label: 'Subject', render: (r) => <><strong>{r.subject}</strong><div className="small" style={{ maxWidth: 480, whiteSpace: 'pre-wrap' }}>{r.message}</div></> },
            { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Received', render: cell.date('createdAt') }]} />
      )}
    </>
  );
}
