'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';

export function ContactForm() {
  const [f, setF] = useState({ name: '', email: '', subject: '', message: '', website: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { const r = await call<{ message: string }>('content/contact', { body: f }); setMsg({ ok: true, text: r.message }); setF({ name: '', email: '', subject: '', message: '', website: '' }); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value }) });
  return (
    <form onSubmit={submit} className="card stack" style={{ padding: 16 }}>
      <div className="grid grid-2"><label className="fld"><span className="lbl">Name</span><input required minLength={3} maxLength={100} {...bind('name')} /></label><label className="fld"><span className="lbl">Email</span><input type="email" required maxLength={100} {...bind('email')} /></label></div>
      <label className="fld"><span className="lbl">Subject</span><input required minLength={4} maxLength={150} {...bind('subject')} /></label>
      <label className="fld"><span className="lbl">Message</span><textarea required minLength={10} rows={6} {...bind('message')} /></label>
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: -9999 }} {...bind('website')} />
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>
  );
}
