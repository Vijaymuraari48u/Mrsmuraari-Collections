'use client';
import { Suspense, useState } from 'react';
import { PortalLogin } from '@/components/portal/PortalLogin';
import { call, errMsg } from '@/lib/client';

function Forgot() {
  const [open, setOpen] = useState(false); const [email, setEmail] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  if (!open) return <button className="btn small ghost" onClick={() => setOpen(true)}>Forgot password?</button>;
  return (
    <form className="row" onSubmit={async (e) => { e.preventDefault(); try { await call('admin/auth/forgot-password', { body: { email } }); setMsg('If that admin account exists, a reset link has been emailed.'); } catch (x) { setMsg(errMsg(x)); } }}>
      <input type="email" required placeholder="Admin email" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn small outline">Send</button>
      {msg && <div className="small" style={{ flexBasis: '100%' }}>{msg}</div>}
    </form>
  );
}
export default function AdminLogin() {
  return <Suspense><PortalLogin title="Admin sign in" endpoint="admin/auth/login" home="/admin/dashboard"><Forgot /></PortalLogin></Suspense>;
}
