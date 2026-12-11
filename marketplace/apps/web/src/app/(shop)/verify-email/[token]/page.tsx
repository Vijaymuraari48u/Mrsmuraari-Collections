'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';

export default function Verify() {
  const { token } = useParams<{ token: string }>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { call(`auth/verify-email/${encodeURIComponent(token)}`, { method: 'POST' }).then(() => setMsg({ ok: true, text: 'Your email address is verified. Thank you!' })).catch((e) => setMsg({ ok: false, text: errMsg(e) })); }, [token]);
  return (
    <div className="auth-box card stack" style={{ padding: 24, textAlign: 'center' }}>
      <h1 style={{ margin: 0 }}>Email verification</h1>
      {msg ? <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div> : <p>Verifying…</p>}
      <Link href="/account" className="btn">Go to my account</Link>
    </div>
  );
}
