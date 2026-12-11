'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';

interface Me { name: string; email: string; phone: string | null; emailVerified: boolean; preferredLanguage: string | null }

export default function Profile() {
  const [me, setMe] = useState<Me | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  useEffect(() => { call<Me>('account/me').then(setMe).catch(() => {}); }, []);
  if (!me) return <div className="skeleton" style={{ height: 160 }} />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await call('account/me', { method: 'PUT', body: { name: me.name, phone: me.phone ?? '', preferredLanguage: me.preferredLanguage ?? undefined } }); setMsg({ ok: true, text: 'Profile updated.' }); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); }
  };
  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next !== pw.confirm) return setMsg({ ok: false, text: 'New passwords do not match.' });
    try { await call('account/password', { body: { current: pw.current, next: pw.next } }); setPw({ current: '', next: '', confirm: '' }); setMsg({ ok: true, text: 'Password changed.' }); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); }
  };
  const resend = async () => { try { await call('auth/resend-verification', { method: 'POST' }); setMsg({ ok: true, text: 'Verification email sent.' }); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); } };
  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`} style={{ gridColumn: '1 / -1' }}>{msg.text}</div>}
      <form onSubmit={save} className="card stack" style={{ padding: 16 }}>
        <h3 style={{ margin: 0 }}>Personal details</h3>
        <label className="fld"><span className="lbl">Name</span><input required value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Email</span><input value={me.email} disabled /> {!me.emailVerified && <button type="button" className="btn small ghost" onClick={resend}>Verify email</button>}</label>
        <label className="fld"><span className="lbl">Mobile</span><input type="tel" value={me.phone ?? ''} onChange={(e) => setMe({ ...me, phone: e.target.value })} /></label>
        <button className="btn">Save</button>
      </form>
      <form onSubmit={change} className="card stack" style={{ padding: 16 }}>
        <h3 style={{ margin: 0 }}>Change password</h3>
        <label className="fld"><span className="lbl">Current password</span><input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></label>
        <label className="fld"><span className="lbl">New password</span><input type="password" required minLength={8} autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Confirm new password</span><input type="password" required autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></label>
        <button className="btn">Change password</button>
      </form>
    </div>
  );
}
