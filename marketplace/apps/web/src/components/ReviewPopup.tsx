'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { ReviewForm } from './ReviewForm';

interface Reminder { id: number; orderNumber: string; orderItemId: number; productName: string; productImage: string | null; totalPending: number }

/** Asks signed-in customers to review delivered items (legacy review popup, max once a day per item after dismissal). */
export function ReviewPopup() {
  const [r, setR] = useState<Reminder | null>(null);
  const [writing, setWriting] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem('mm_review_popup_seen')) return;
    const t = setTimeout(() => {
      call<{ show: boolean; reminder?: Reminder }>('reviews/popup').then((x) => { if (x.show && x.reminder) setR(x.reminder); sessionStorage.setItem('mm_review_popup_seen', '1'); }).catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, []);

  if (!r) return null;
  const dismiss = () => { call(`reviews/popup/${r.id}/dismiss`, { method: 'POST' }).catch(() => {}); setR(null); };

  if (writing) return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && setWriting(false)}>
      <div className="modal"><ReviewForm orderItemId={r.orderItemId} productName={r.productName} image={r.productImage} onDone={() => { setWriting(false); setR(null); }} onCancel={() => setWriting(false)} /></div>
    </div>
  );
  return (
    <div className="popup card" style={{ padding: 14 }} role="dialog" aria-label="Review your purchase">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {r.productImage && <img src={r.productImage} alt="" width={56} height={70} style={{ objectFit: 'cover', borderRadius: 6 }} />}
        <div style={{ flex: 1 }}>
          <strong>How was your purchase?</strong>
          <div className="small muted">{r.productName} · Order {r.orderNumber}</div>
          {r.totalPending > 1 && <div className="small muted">{r.totalPending - 1} more item(s) waiting for your review</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn small" onClick={() => setWriting(true)}>Write a review</button>
            <button className="btn small ghost" onClick={dismiss}>Later</button>
          </div>
        </div>
      </div>
    </div>
  );
}
