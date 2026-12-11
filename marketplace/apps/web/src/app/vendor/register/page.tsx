'use client';
import { useState } from 'react';
import Link from 'next/link';
import { call, errMsg } from '@/lib/client';

export default function VendorRegister() {
  const [f, setF] = useState({ displayName: '', legalName: '', name: '', email: '', phone: '', password: '', confirm: '', gstin: '', pan: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (f.password !== f.confirm) return setErr('Passwords do not match.');
    setBusy(true);
    try {
      const { confirm: _c, ...body } = f;
      await call('vendor/register', { body: { ...body, gstin: f.gstin || undefined, pan: f.pan || undefined } });
      // Registration does not start a session; sign in straight away.
      await call('vendor/auth/login', { body: { email: f.email, password: f.password } });
      window.location.href = '/vendor/dashboard';
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  return (
    <div className="portal-bg">
      <form onSubmit={submit} className="card stack" style={{ padding: 28, width: '100%', maxWidth: 560 }}>
        <h1 style={{ margin: 0 }}>Sell on MrsMuraari</h1>
        <p className="small muted" style={{ margin: 0 }}>Create your seller account. We review every application; you can add products once approved.</p>
        <div className="grid grid-2">
          <label className="fld"><span className="lbl">Store name *</span><input required value={f.displayName} onChange={set('displayName')} /></label>
          <label className="fld"><span className="lbl">Legal business name</span><input value={f.legalName} onChange={set('legalName')} /></label>
          <label className="fld"><span className="lbl">Your name *</span><input required value={f.name} onChange={set('name')} /></label>
          <label className="fld"><span className="lbl">Mobile *</span><input required inputMode="tel" value={f.phone} onChange={set('phone')} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Email *</span><input type="email" required autoComplete="username" value={f.email} onChange={set('email')} /></label>
          <label className="fld"><span className="lbl">Password *</span><input type="password" required autoComplete="new-password" value={f.password} onChange={set('password')} /></label>
          <label className="fld"><span className="lbl">Confirm password *</span><input type="password" required autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></label>
          <label className="fld"><span className="lbl">GSTIN</span><input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} /></label>
          <label className="fld"><span className="lbl">PAN</span><input value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} /></label>
        </div>
        <div className="small muted">Password: at least 8 characters. GSTIN and PAN can be added later, but are needed before payouts.</div>
        {err && <div className="alert error">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Creating account…' : 'Create seller account'}</button>
        <p className="small">Already selling with us? <Link href="/vendor/login"><u>Sign in</u></Link></p>
      </form>
    </div>
  );
}
