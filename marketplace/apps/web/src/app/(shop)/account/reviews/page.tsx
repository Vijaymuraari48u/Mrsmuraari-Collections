'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { ReviewForm } from '@/components/ReviewForm';

interface Pending { id: number; orderItemId: number; orderItem: { productName: string; image: string | null; size: string | null; color: string | null } }

/** Pending reviews for delivered items (legacy /profile/reviews). */
export default function MyReviews() {
  const [items, setItems] = useState<Pending[] | null>(null);
  const [open, setOpen] = useState<Pending | null>(null);
  const load = () => call<Pending[]>('reviews/pending').then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  if (open) return <div className="card" style={{ padding: 16, maxWidth: 640 }}><ReviewForm orderItemId={open.orderItemId} productName={open.orderItem.productName} onDone={() => { setOpen(null); load(); }} onCancel={() => setOpen(null)} /></div>;
  return (
    <div className="stack">
      <h2 style={{ margin: 0 }}>Waiting for your review</h2>
      {items && !items.length && <p className="muted">You have no items waiting for a review. Thank you!</p>}
      {items?.map((p) => (
        <div key={p.id} className="card row" style={{ padding: 12, gap: 12 }}>
          <div style={{ flex: 1 }}><strong>{p.orderItem.productName}</strong><div className="small muted">{[p.orderItem.size, p.orderItem.color].filter(Boolean).join(' · ')}</div></div>
          <button className="btn small" onClick={() => setOpen(p)}>Write a review</button>
        </div>
      ))}
    </div>
  );
}
