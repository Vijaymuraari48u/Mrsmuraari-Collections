'use client';
import Link from 'next/link';
import { useCallback, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';
import { safeNext } from '@/lib/nav';
import { GoogleButton } from '@/components/GoogleButton';

function RegisterForm() {
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (f.password !== f.confirm) return setErr('Passwords do not match.');
    setBusy(true);
    try {
      const ref = document.cookie.match(/(?:^|; )mm_ref=([^;]+)/)?.[1];
      await call('auth/register', { body: { name: f.name, email: f.email, phone: f.phone || undefined, password: f.password, affiliateCode: ref ? decodeURIComponent(ref) : undefined } });
      window.location.href = next;
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  const google = useCallback(async (credential: string) => { try { await call('auth/google', { body: { credential } }); window.location.href = next; } catch (x) { setErr(errMsg(x)); } }, [next]);
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return (
    <div className="auth-box card stack" style={{ padding: 24 }}>
      <h1 style={{ margin: 0 }}>Create your account</h1>
      <form onSubmit={submit} className="stack">
        <label className="fld"><span className="lbl">Full name</span><input required autoComplete="name" {...bind('name')} /></label>
        <label className="fld"><span className="lbl">Email</span><input type="email" required autoComplete="email" {...bind('email')} /></label>
        <label className="fld"><span className="lbl">Mobile (optional)</span><input type="tel" autoComplete="tel" {...bind('phone')} /></label>
        <div><label className="fld"><span className="lbl">Password</span><input type="password" required minLength={8} autoComplete="new-password" {...bind('password')} /></label><div className="small muted">At least 8 characters.</div></div>
        <label className="fld"><span className="lbl">Confirm password</span><input type="password" required autoComplete="new-password" {...bind('confirm')} /></label>
        {err && <div className="alert error">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <GoogleButton onCredential={google} />
      <div className="small" style={{ textAlign: 'center' }}>Already have an account? <Link href="/login"><u>Sign in</u></Link></div>
    </div>
  );
}
export default function Page() { return <Suspense><RegisterForm /></Suspense>; }
