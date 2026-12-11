'use client';
import Link from 'next/link';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';

export default function Forgot() {
  const [email, setEmail] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await call('auth/forgot-password', { body: { email } }); setMsg({ ok: true, text: 'If an account exists for that email, we have sent a password reset link.' }); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="auth-box card stack" style={{ padding: 24 }}>
      <h1 style={{ margin: 0 }}>Forgot password</h1>
      <p className="muted" style={{ margin: 0 }}>Enter your email and we&apos;ll send you a reset link.</p>
      <label className="fld"><span className="lbl">Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <button className="btn" disabled={busy}>Send reset link</button>
      <Link href="/login" className="small">Back to sign in</Link>
    </form>
  );
}
