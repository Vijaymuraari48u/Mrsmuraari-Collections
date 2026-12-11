'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { call, errMsg } from '@/lib/client';

/** Abandoned-cart email link (/cart/restore/:token) — the proxy stores the restored cart token in the cart cookie. */
export default function RestoreCart() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    call(`cart/restore/${encodeURIComponent(token)}`).then(() => { window.dispatchEvent(new Event('cart:changed')); router.replace('/cart'); }).catch((e) => setErr(errMsg(e)));
  }, [token, router]);
  return <div className="section" style={{ textAlign: 'center' }}>{err ? <><div className="alert error">{err}</div><Link className="btn" href="/shop">Continue shopping</Link></> : <p>Restoring your bag…</p>}</div>;
}
