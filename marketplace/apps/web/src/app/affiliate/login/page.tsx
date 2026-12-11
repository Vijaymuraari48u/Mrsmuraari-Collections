'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';
import { safeNext } from '@/lib/nav';

function Login() {
  const next = safeNext(useSearchParams().get('next'), '/affiliate/dashboard');
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'password') return go(async () => { await call('affiliate/auth/login', { body: { email, password } }); window.location.href = next; });
    if (!sent) return go(async () => { await call('affiliate/auth/otp/request', { body: { email } }); setSent(true); setInfo('If an affiliate account exists for this email, a 6-digit code has been sent.'); });
    return go(async () => { await call('affiliate/auth/otp/verify', { body: { email, code } }); window.location.href = next; });
  };
  return (
    <div className="portal-bg">
      <form onSubmit={submit} className="card stack" style={{ padding: 28, width: '100%', maxWidth: 400 }}>
        <h1 style={{ margin: 0 }}>Affiliate sign in</h1>
        <nav className="tabs" style={{ margin: 0 }}>
          <button type="button" className={mode === 'password' ? 'active' : ''} onClick={() => { setMode('password'); setErr(null); setInfo(null); }}>Password</button>
          <button type="button" className={mode === 'otp' ? 'active' : ''} onClick={() => { setMode('otp'); setErr(null); setInfo(null); setSent(false); }}>Email code</button>
        </nav>
        <label className="fld"><span className="lbl">Email</span><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={mode === 'otp' && sent} /></label>
        {mode === 'password' && <label className="fld"><span className="lbl">Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
        {mode === 'otp' && sent && <label className="fld"><span className="lbl">6-digit code</span><input inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>}
        {info && <div className="alert info">{info}</div>}
        {err && <div className="alert error">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'password' ? 'Sign in' : sent ? 'Verify & sign in' : 'Email me a code'}</button>
        <p className="small">Not an affiliate yet? <Link href="/affiliate/apply"><u>Join the programme</u></Link></p>
      </form>
    </div>
  );
}
export default function Page() { return <Suspense><Login /></Suspense>; }
