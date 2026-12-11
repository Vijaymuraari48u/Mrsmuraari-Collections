'use client';
import { useState } from 'react';
import Link from 'next/link';
import { call, errMsg } from '@/lib/client';

/** Set a new password from an emailed reset link. `submit` sends the token + password to the right portal. */
export function ResetPassword({ title, submit, loginHref }: { title: string; submit: (password: string) => Promise<unknown>; loginHref: string }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (pw !== pw2) return setErr('Passwords do not match.');
    setBusy(true);
    try { await submit(pw); setDone(true); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="portal-bg">
      <form onSubmit={go} className="card stack" style={{ padding: 28, width: '100%', maxWidth: 400 }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
        {done ? (
          <><div className="alert ok">Your password has been changed.</div><Link className="btn" href={loginHref}>Sign in</Link></>
        ) : (<>
          <label className="fld"><span className="lbl">New password</span><input type="password" required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Confirm new password</span><input type="password" required autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
          <div className="small muted">At least 8 characters.</div>
          {err && <div className="alert error">{err}</div>}
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
        </>)}
      </form>
    </div>
  );
}

/** Small "Forgot password?" control for portal login pages. */
export function ForgotPassword({ endpoint, placeholder }: { endpoint: string; placeholder: string }) {
  const [open, setOpen] = useState(false); const [email, setEmail] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  if (!open) return <button type="button" className="btn small ghost" onClick={() => setOpen(true)}>Forgot password?</button>;
  return (
    <form className="row" style={{ flexWrap: 'wrap' }} onSubmit={async (e) => { e.preventDefault(); try { await call(endpoint, { body: { email } }); setMsg('If that account exists, a reset link has been emailed. It is valid for 1 hour.'); } catch (x) { setMsg(errMsg(x)); } }}>
      <input type="email" required placeholder={placeholder} value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1 }} /><button className="btn small outline">Send link</button>
      {msg && <div className="small" style={{ flexBasis: '100%' }}>{msg}</div>}
    </form>
  );
}
