'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { call, errMsg } from '@/lib/client';
import { inr } from '@/lib/format';

export default function AffiliateApply() {
  const [f, setF] = useState({ name: '', email: '', phone: '', socialLink: '', couponCode: '', password: '', confirm: '' });
  const [pk, setPk] = useState<Array<{ key: string; name: string; pct: number; price: number; tag?: string }>>([]);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { call<any[]>('affiliate/packages').then(setPk).catch(() => {}); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (f.password !== f.confirm) return setErr('Passwords do not match.');
    setBusy(true);
    try {
      const { confirm: _c, ...body } = f;
      await call('affiliate/apply', { body: { ...body, couponCode: f.couponCode || undefined } });
      // Applying does not start a session; sign in straight away.
      await call('affiliate/auth/login', { body: { email: f.email, password: f.password } });
      window.location.href = '/affiliate/dashboard';
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  return (
    <div className="portal-bg">
      <form onSubmit={submit} className="card stack" style={{ padding: 28, width: '100%', maxWidth: 560 }}>
        <h1 style={{ margin: 0 }}>Join the MrsMuraari affiliate programme</h1>
        <p className="small muted" style={{ margin: 0 }}>Share your coupon code or link. Your followers get a discount and you earn commission on every delivered order.</p>
        {pk.length > 0 && <div className="small">Commission plans: {pk.map((p) => `${p.name} ${p.pct}%${p.price ? ` (${inr(p.price)})` : ' (free)'}`).join(' · ')}</div>}
        <div className="grid grid-2">
          <label className="fld"><span className="lbl">Full name *</span><input required value={f.name} onChange={set('name')} /></label>
          <label className="fld"><span className="lbl">Mobile</span><input inputMode="tel" value={f.phone} onChange={set('phone')} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Email *</span><input type="email" required autoComplete="username" value={f.email} onChange={set('email')} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Instagram / YouTube / blog link</span><input value={f.socialLink} onChange={set('socialLink')} placeholder="https://" /></label>
          <div style={{ gridColumn: '1 / -1' }}><label className="fld"><span className="lbl">Preferred coupon code</span><input value={f.couponCode} maxLength={20} onChange={(e) => setF({ ...f, couponCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="e.g. PRIYA10 (letters and numbers)" /></label><div className="small muted">Leave blank and we will create one for you.</div></div>
          <label className="fld"><span className="lbl">Password *</span><input type="password" required autoComplete="new-password" value={f.password} onChange={set('password')} /></label>
          <label className="fld"><span className="lbl">Confirm password *</span><input type="password" required autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></label>
        </div>
        {err && <div className="alert error">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Submitting…' : 'Apply'}</button>
        <p className="small">Already an affiliate? <Link href="/affiliate/login"><u>Sign in</u></Link></p>
      </form>
    </div>
  );
}
