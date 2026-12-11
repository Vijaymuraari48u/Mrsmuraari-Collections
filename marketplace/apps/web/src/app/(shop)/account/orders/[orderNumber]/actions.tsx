'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errMsg } from '@/lib/client';

const CANCELLABLE = ['PENDING', 'CONFIRMED', 'PROCESSING'];

export function OrderActions({ orderNumber, status, deliveredAt, hasReturn, items }: { orderNumber: string; status: string; deliveredAt: string | null; hasReturn: boolean; items: Array<{ id: number; name: string }> }) {
  const router = useRouter();
  const [mode, setMode] = useState<'cancel' | 'return' | null>(null);
  const [reason, setReason] = useState(''); const [itemId, setItemId] = useState<number | ''>('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const canReturn = status === 'DELIVERED' && !hasReturn && !!deliveredAt && Date.now() - new Date(deliveredAt).getTime() <= 7 * 86400_000;
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      if (mode === 'cancel') await call(`account/orders/${orderNumber}/cancel`, { body: { reason } });
      else await call(`account/orders/${orderNumber}/return`, { body: { reason, orderItemId: itemId || undefined } });
      setMode(null); router.refresh();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="card stack" style={{ padding: 16 }}>
      <a className="btn outline" href={`/api/account/orders/${encodeURIComponent(orderNumber)}/invoice`} target="_blank" rel="noopener">Download invoice</a>
      {CANCELLABLE.includes(status) && <button className="btn ghost" onClick={() => setMode('cancel')}>Cancel order</button>}
      {canReturn && <button className="btn ghost" onClick={() => setMode('return')}>Request a return</button>}
      {mode && (
        <div className="stack">
          {mode === 'return' && items.length > 1 && <select value={itemId} onChange={(e) => setItemId(e.target.value ? Number(e.target.value) : '')}><option value="">Whole order</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>}
          <textarea rows={3} placeholder={mode === 'cancel' ? 'Reason for cancelling (optional)' : 'Why do you want to return this?'} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
          {err && <div className="alert error">{err}</div>}
          <div className="row"><button className="btn small" disabled={busy || (mode === 'return' && !reason.trim())} onClick={submit}>{mode === 'cancel' ? 'Confirm cancellation' : 'Submit return request'}</button><button className="btn small ghost" onClick={() => setMode(null)}>Back</button></div>
        </div>
      )}
    </div>
  );
}
