'use client';
import Link from 'next/link';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, Kpi } from '@/components/admin/kit';
import { dateTime, inr, label, statusTone } from '@/lib/format';

export default function AffiliateWallet() {
  const { data: w, reload } = useLoad<any>('affiliate/wallet');
  const { data: me } = useLoad<any>('affiliate/me');
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!w || !me) return <div className="skeleton" style={{ height: 200 }} />;
  const payTo = me.payoutMethod === 'upi' ? `UPI ${me.upiId}` : me.payoutMethod === 'bank' ? `${me.bankHolder} · ${me.bankAccount} · ${me.bankIfsc}` : null;
  const withdraw = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try { await call('affiliate/wallet/withdraw', { body: { amount: Number(amount) } }); setMsg({ ok: true, text: 'Withdrawal requested. We will transfer it to you shortly.' }); setAmount(''); reload(); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Wallet & withdrawals" />
      <div className="kpis"><Kpi label="Available balance" value={inr(w.balance)} /><Kpi label="Minimum withdrawal" value={inr(w.minWithdrawal)} /></div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <form onSubmit={withdraw} className="card stack" style={{ padding: 16, maxWidth: 520, marginBottom: 16 }}>
        <h3 style={{ margin: 0 }}>Withdraw</h3>
        {payTo ? <div className="small">Paid to: <strong>{payTo}</strong> · <Link href="/affiliate/profile"><u>change</u></Link></div>
          : <div className="alert info">Add your UPI ID or bank account in <Link href="/affiliate/profile"><u>Profile & payout</u></Link> before withdrawing.</div>}
        <div className="row">
          <input type="number" min={w.minWithdrawal} max={w.balance} step="0.01" required placeholder={`₹${w.minWithdrawal} or more`} value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!payTo || w.balance < w.minWithdrawal} />
          <button type="button" className="btn small ghost" onClick={() => setAmount(String(Math.floor(w.balance * 100) / 100))} disabled={!payTo}>All</button>
          <button className="btn" disabled={busy || !payTo || w.balance < w.minWithdrawal}>{busy ? 'Requesting…' : 'Request withdrawal'}</button>
        </div>
        {w.balance < w.minWithdrawal && <div className="small muted">You can withdraw once your balance reaches {inr(w.minWithdrawal)}.</div>}
      </form>
      <div className="grid grid-2">
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Withdrawals</h3>
          {(w.withdrawals ?? []).map((x: any) => (
            <div key={x.id} className="row between small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span><strong>{inr(x.amount)}</strong> · {dateTime(x.createdAt)}{x.reference && <div className="muted">Ref {x.reference}</div>}{x.reason && <div className="muted">{x.reason}</div>}</span>
              <span className={`badge ${statusTone(x.status)}`}>{label(x.status)}</span>
            </div>
          ))}
          {!(w.withdrawals ?? []).length && <p className="small muted">No withdrawals yet.</p>}
        </div>
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>Wallet history</h3>
          {(w.ledger ?? []).map((e: any) => (
            <div key={e.id} className="row between small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span>{e.note ?? label(e.kind)}<div className="muted">{dateTime(e.createdAt)}</div></span>
              <strong style={{ color: e.type === 'credit' ? 'var(--ok, #2e7d32)' : 'var(--bad)' }}>{e.type === 'credit' ? '+' : '−'}{inr(e.amount)}</strong>
            </div>
          ))}
          {!(w.ledger ?? []).length && <p className="small muted">Commission is added here once a delivered order passes the waiting period.</p>}
        </div>
      </div>
    </>
  );
}
