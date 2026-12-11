'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { dateTime, label } from '@/lib/format';

interface T { orderNumber: string; status: string; createdAt: string; expectedDelivery: string | null; deliveredAt: string | null; history: Array<{ status: string; at: string }>;
  shipments: Array<{ courier: string | null; awb: string | null; trackingUrl: string | null; status: string; events: Array<{ status: string | null; raw: string | null; location: string | null; at: string }> }> }

export default function Track() {
  const [f, setF] = useState({ orderNumber: '', email: '' });
  const [r, setR] = useState<T | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null); setR(null);
    try { setR(await call<T>('track', { body: { orderNumber: f.orderNumber.trim().toUpperCase(), email: f.email } })); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="section page-narrow">
      <h1>Track your order</h1>
      <form onSubmit={submit} className="card grid grid-2" style={{ padding: 16 }}>
        <label className="fld"><span className="lbl">Order number</span><input required placeholder="AUR-000123" value={f.orderNumber} onChange={(e) => setF({ ...f, orderNumber: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Email used for the order</span><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <button className="btn" disabled={busy} style={{ gridColumn: '1 / -1' }}>{busy ? 'Checking…' : 'Track'}</button>
      </form>
      {err && <div className="alert error">{err}</div>}
      {r && (
        <div className="card stack" style={{ padding: 16, marginTop: 16 }}>
          <div className="row between"><strong>{r.orderNumber}</strong><span className="badge">{label(r.status)}</span></div>
          {r.shipments.map((s, i) => (
            <div key={i} className="stack">
              <div className="small">{s.courier} {s.awb && `· AWB ${s.awb}`} {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer"><u>Courier tracking</u></a>}</div>
              <ul className="timeline">{s.events.map((e, n) => <li key={n}><strong>{label(e.status ?? e.raw)}</strong><div className="small muted">{[e.location, dateTime(e.at)].filter(Boolean).join(' · ')}</div></li>)}</ul>
            </div>
          ))}
          <ul className="timeline">{[...r.history].reverse().map((h, n) => <li key={n}><strong>{label(h.status)}</strong><div className="small muted">{dateTime(h.at)}</div></li>)}</ul>
        </div>
      )}
    </div>
  );
}
