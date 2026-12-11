'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { call, errMsg } from '@/lib/client';

/** One-click unsubscribe from cart reminder emails. A button press (not a GET) so link scanners can't unsubscribe people. */
export default function Unsubscribe() {
  const { token } = useParams<{ token: string }>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = () => call<{ message: string }>(`cart/unsubscribe/${encodeURIComponent(token)}`, { method: 'POST' }).then((r) => setMsg({ ok: true, text: r.message })).catch((e) => setMsg({ ok: false, text: errMsg(e) }));
  return (
    <div className="section" style={{ maxWidth: 520, margin: '0 auto', textAlign: 'center' }}>
      <h1>Cart reminder emails</h1>
      {msg ? <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div> : <><p>Stop receiving reminder emails about items left in your bag?</p><button className="btn" onClick={go}>Unsubscribe</button></>}
    </div>
  );
}
