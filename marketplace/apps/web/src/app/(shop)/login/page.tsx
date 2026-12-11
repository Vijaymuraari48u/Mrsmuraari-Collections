'use client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { call, errMsg } from '@/lib/client';
import { safeNext } from '@/lib/nav';
import { GoogleButton } from '@/components/GoogleButton';

function LoginForm() {
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const done = () => { window.location.href = next; };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call('auth/login', { body: { email, password } }); done(); } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  const google = useCallback(async (credential: string) => { try { await call('auth/google', { body: { credential } }); done(); } catch (x) { setErr(errMsg(x)); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="auth-box card stack" style={{ padding: 24 }}>
      <h1 style={{ margin: 0 }}>Sign in</h1>
      <form onSubmit={submit} className="stack">
        <label className="fld"><span className="lbl">Email</span><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="fld"><span className="lbl">Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {err && <div className="alert error">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="row between small"><Link href="/forgot-password">Forgot password?</Link><Link href={`/register${next !== '/account' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link></div>
      <GoogleButton onCredential={google} />
    </div>
  );
}
export default function Page() { return <Suspense><LoginForm /></Suspense>; }
