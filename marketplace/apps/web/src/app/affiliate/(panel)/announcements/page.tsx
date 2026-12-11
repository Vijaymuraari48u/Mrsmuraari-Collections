'use client';
import { useEffect } from 'react';
import { call } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';
import { date } from '@/lib/format';

export default function AffiliateAnnouncements() {
  const { data } = useLoad<any[]>('affiliate/announcements');
  // Opening this page marks everything shown as read.
  useEffect(() => { for (const a of data ?? []) if (!a.read) call(`affiliate/announcements/${a.id}/read`, { method: 'POST' }).catch(() => {}); }, [data]);
  return (
    <>
      <PageHead title="Announcements" />
      <div className="stack">
        {(data ?? []).map((a) => (
          <div key={a.id} className="card stack" style={{ padding: 16, borderLeft: a.read ? undefined : '4px solid var(--brand)' }}>
            <div className="row between"><strong>{a.isPinned && '📌 '}{a.title}</strong><span className="small muted">{date(a.publishedAt)}{!a.read && <span className="badge" style={{ marginLeft: 6 }}>New</span>}</span></div>
            {a.imageUrl && <img src={a.imageUrl} alt="" style={{ maxWidth: '100%', borderRadius: 6 }} />}
            <div style={{ whiteSpace: 'pre-wrap' }}>{a.message}</div>
            {a.ctaUrl && <a className="btn small" style={{ alignSelf: 'flex-start' }} href={a.ctaUrl} target="_blank" rel="noopener noreferrer">{a.ctaText || 'Open'}</a>}
          </div>
        ))}
        {data && !data.length && <p className="muted">No announcements yet.</p>}
      </div>
    </>
  );
}
