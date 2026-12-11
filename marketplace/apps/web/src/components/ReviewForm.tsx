'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';

/** Review form with the legacy rules: 1–5 stars, 5–3000 characters, up to 5 images (JPEG/PNG/WebP, 3MB each). */
export function ReviewForm({ orderItemId, productName, image, onDone, onCancel }: { orderItemId: number; productName: string; image?: string | null; onDone?: () => void; onCancel?: () => void }) {
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const pick = (list: FileList | null) => {
    const arr = Array.from(list ?? []);
    if (arr.length > 5) return setErr('You can upload up to 5 images.');
    if (arr.some((f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))) return setErr('Uploaded file must be a valid image (JPEG, PNG, or WebP).');
    if (arr.some((f) => f.size > 3 * 1024 * 1024)) return setErr('Uploaded image must not exceed 3MB in size.');
    setErr(null); setFiles(arr);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating < 1) return setErr('Please select a star rating between 1 and 5 stars.');
    if (body.trim().length < 5) return setErr('Please write a review with at least 5 characters.');
    const fd = new FormData();
    fd.append('orderItemId', String(orderItemId)); fd.append('rating', String(rating)); fd.append('title', title); fd.append('body', body);
    files.forEach((f) => fd.append('images', f));
    setBusy(true); setErr(null);
    try { const r = await call<{ message: string }>('reviews', { form: fd }); setDone(r.message); setTimeout(() => onDone?.(), 1800); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };

  if (done) return <div className="alert ok">{done}</div>;
  return (
    <form onSubmit={submit} className="stack">
      <div className="row">{image && <img src={image} alt="" width={50} height={62} style={{ objectFit: 'cover', borderRadius: 6 }} />}<h3 style={{ margin: 0 }}>Review: {productName}</h3></div>
      <div role="radiogroup" aria-label="Rating" style={{ fontSize: '1.8rem' }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)}
            style={{ background: 'none', border: 0, cursor: 'pointer', color: n <= rating ? 'var(--gold)' : '#ccc', fontSize: 'inherit' }}>★</button>
        ))}
      </div>
      <label className="fld"><span className="lbl">Title (optional)</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} /></label>
      <div><label className="fld"><span className="lbl">Your review</span><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={3000} required /></label><div className="small muted">{body.length}/3000</div></div>
      <label className="fld"><span className="lbl">Photos (up to 5)</span><input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files)} /></label>
      {err && <div className="alert error">{err}</div>}
      <div className="row"><button className="btn" disabled={busy}>{busy ? 'Submitting…' : 'Submit review'}</button>{onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
