'use client';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';
import { safeNext } from '@/lib/nav';

/** Email + password login for a portal. The proxy turns the returned token into an httpOnly cookie. */
export function PortalLogin({ title, endpoint, home, children }: { title: string; endpoint: string; home: string; children?: React.ReactNode }) {
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'), home);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call(endpoint, { body: { email, password } }); window.location.href = next; } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  return (
    <div className="portal-bg">
      <div className="card stack" style={{ padding: 28, width: '100%', maxWidth: 400 }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
        <form onSubmit={submit} className="stack">
          <label className="fld"><span className="lbl">Email</span><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {err && <div className="alert error">{err}</div>}
          <button className="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        {children}
      </div>
    </div>
  );
}
