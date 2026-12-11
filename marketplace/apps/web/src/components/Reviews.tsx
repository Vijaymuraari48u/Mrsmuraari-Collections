'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { date } from '@/lib/format';

interface Review { id: number; rating: number; title: string | null; body: string | null; images: string[]; verifiedPurchase: boolean; adminReply: string | null; createdAt: string; author: string }
interface Page { items: Review[]; total: number; page: number; pageSize: number; distribution: Record<string, number> }

export function Reviews({ productId, avg, count }: { productId: number; avg: number; count: number }) {
  const [data, setData] = useState<Page | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<string | null>(null);
  useEffect(() => { call<Page>(`reviews/product/${productId}`, { query: { page } }).then(setData).catch(() => {}); }, [productId, page]);
  const total = data?.total ?? count;
  return (
    <section className="section" id="reviews">
      <h2>Customer reviews</h2>
      {total === 0 ? <p className="muted">No reviews yet. Customers who bought this product can review it from their orders.</p> : (
        <div className="grid" style={{ gridTemplateColumns: 'minmax(200px, 260px) 1fr', gap: 24 }}>
          <div>
            <div style={{ fontSize: '2.2rem', fontWeight: 700 }}>{avg.toFixed(1)} <span className="stars">★</span></div>
            <div className="muted small">{total} review{total === 1 ? '' : 's'}</div>
            {data && [5, 4, 3, 2, 1].map((r) => {
              const n = data.distribution[r] ?? 0; const w = total ? Math.round((n / total) * 100) : 0;
              return <div key={r} className="row small" style={{ gap: 6 }}><span style={{ width: 22 }}>{r}★</span><div style={{ flex: 1, height: 6, background: '#eee', borderRadius: 4 }}><div style={{ width: `${w}%`, height: 6, background: 'var(--gold)', borderRadius: 4 }} /></div><span className="muted" style={{ width: 30 }}>{n}</span></div>;
            })}
          </div>
          <div className="stack">
            {data?.items.map((r) => (
              <div key={r.id} className="card" style={{ padding: 14 }}>
                <div className="row between"><span className="stars">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span><span className="small muted">{date(r.createdAt)}</span></div>
                {r.title && <strong>{r.title}</strong>}
                <p style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{r.body}</p>
                {r.images.length > 0 && <div className="row">{r.images.map((src) => <button key={src} onClick={() => setZoom(src)} style={{ border: 0, padding: 0, background: 'none', cursor: 'zoom-in' }}><img src={src} alt="Customer photo" width={64} height={64} style={{ objectFit: 'cover', borderRadius: 6 }} /></button>)}</div>}
                <div className="small muted">{r.author}{r.verifiedPurchase && <span className="badge ok" style={{ marginLeft: 6 }}>Verified purchase</span>}</div>
                {r.adminReply && <div className="alert info small" style={{ marginBottom: 0 }}><strong>MrsMuraari replied:</strong> {r.adminReply}</div>}
              </div>
            ))}
            {data && data.total > data.pageSize && (
              <div className="row"><button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span className="small">Page {page} of {Math.ceil(data.total / data.pageSize)}</span><button className="btn small outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</button></div>
            )}
          </div>
        </div>
      )}
      {zoom && <div className="modal-bg" onClick={() => setZoom(null)}><img src={zoom} alt="" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 8 }} /></div>}
    </section>
  );
}
