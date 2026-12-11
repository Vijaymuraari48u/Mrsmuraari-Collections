'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';

export default function Profile() {
  const { data: me, reload } = useLoad<any>('admin/auth/me');
  const [f, setF] = useState({ name: '', email: '', currentPassword: '', newPassword: '', confirm: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (me) setF((x) => ({ ...x, name: me.name, email: me.email })); }, [me]);
  if (!me) return <div className="skeleton" style={{ height: 200 }} />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (f.newPassword && f.newPassword !== f.confirm) return setMsg({ ok: false, text: 'New passwords do not match.' });
    try {
      await call('admin/auth/me', { method: 'PUT', body: { name: f.name, email: f.email, currentPassword: f.currentPassword || undefined, newPassword: f.newPassword || undefined } });
      setF({ ...f, currentPassword: '', newPassword: '', confirm: '' }); setMsg({ ok: true, text: 'Profile updated.' }); reload();
    } catch (x) { setMsg({ ok: false, text: errMsg(x) }); }
  };
  return (
    <>
      <PageHead title="My profile" />
      <form onSubmit={save} className="card stack" style={{ padding: 16, maxWidth: 520 }}>
        {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
        <div className="small muted">Role: {me.role}</div>
        <label className="fld"><span className="lbl">Name</span><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Login email</span><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <hr />
        <div><label className="fld"><span className="lbl">Current password</span><input type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} /></label><div className="small muted">Required to change your email or password.</div></div>
        <label className="fld"><span className="lbl">New password</span><input type="password" autoComplete="new-password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Confirm new password</span><input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></label>
        <button className="btn">Save</button>
      </form>
    </>
  );
}
