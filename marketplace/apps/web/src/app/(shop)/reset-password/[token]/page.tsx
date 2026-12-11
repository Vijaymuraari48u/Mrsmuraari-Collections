'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';

export default function Reset() {
  const { token } = useParams<{ token: string }>();
  const [p, setP] = useState(''); const [c, setC] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (p !== c) return setMsg({ ok: false, text: 'Passwords do not match.' });
    setBusy(true);
    try { await call(`auth/reset-password/${encodeURIComponent(token)}`, { body: { password: p } }); setMsg({ ok: true, text: 'Your password has been reset. You can now sign in.' }); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="auth-box card stack" style={{ padding: 24 }}>
      <h1 style={{ margin: 0 }}>Choose a new password</h1>
      <label className="fld"><span className="lbl">New password</span><input type="password" required minLength={8} autoComplete="new-password" value={p} onChange={(e) => setP(e.target.value)} /></label>
      <label className="fld"><span className="lbl">Confirm password</span><input type="password" required autoComplete="new-password" value={c} onChange={(e) => setC(e.target.value)} /></label>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      {msg?.ok ? <Link href="/login" className="btn">Sign in</Link> : <button className="btn" disabled={busy}>Reset password</button>}
    </form>
  );
}
