'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { loadRazorpay } from '@/lib/razorpay';
import { useLoad, PageHead } from '@/components/admin/kit';
import { dateTime, inr, label, statusTone } from '@/lib/format';

export default function AffiliatePackages() {
  const { data: me, reload: reloadMe } = useLoad<any>('affiliate/me');
  const { data: pk } = useLoad<any[]>('affiliate/packages');
  const { data: reqs, reload } = useLoad<any[]>('affiliate/packages/requests');
  const [manual, setManual] = useState<any>(null);
  const [ref, setRef] = useState(''); const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!me || !pk) return <div className="skeleton" style={{ height: 200 }} />;
  const payOnline = async (p: any) => {
    setMsg(null); setBusy(p.key);
    try {
      const r = await call<any>('affiliate/packages/purchase', { body: { package: p.key, method: 'razorpay' } });
      if (!r.razorpay) throw new Error('Online payment is not available right now. Use “Paid by UPI / bank” instead.');
      if (!(await loadRazorpay()) || !window.Razorpay) throw new Error('Could not load the payment window. Check your connection and try again.');
      const rzp = new window.Razorpay({ key: r.razorpay.key, order_id: r.razorpay.orderId, amount: r.razorpay.amount, currency: r.razorpay.currency, name: r.razorpay.name, description: r.razorpay.description,
        prefill: { name: me.name, email: me.email, contact: me.phone ?? '' }, theme: { color: '#240E4E' },
        handler: async (resp: Record<string, string>) => {
          try { await call('affiliate/packages/verify', { body: resp }); setMsg({ ok: true, text: `Payment received — ${p.name} is now active.` }); reloadMe(); reload(); }
          catch (x) { setMsg({ ok: false, text: `${errMsg(x)} If money was deducted, it will be matched automatically or refunded.` }); }
        },
        modal: { ondismiss: () => setBusy(null) } });
      rzp.on('payment.failed', () => setMsg({ ok: false, text: 'Payment failed. No money was taken; please try again.' }));
      rzp.open();
    } catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(null); }
  };
  const submitManual = async (e: React.FormEvent) => {
    e.preventDefault(); if (!file) return setMsg({ ok: false, text: 'Attach a payment screenshot.' });
    const fd = new FormData(); fd.append('file', file); fd.append('package', manual.key); fd.append('paymentRef', ref);
    setBusy(manual.key);
    try { await call('affiliate/packages/proof', { form: fd }); setMsg({ ok: true, text: 'Payment proof sent. We will activate your plan after checking it.' }); setManual(null); setRef(''); setFile(null); reload(); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(null); }
  };
  return (
    <>
      <PageHead title="Commission plans" />
      <p className="small">Your current plan: <strong>{pk.find((p) => p.key === me.packageKey)?.name ?? me.packageKey}</strong> · commission <strong>{me.rate}%</strong>{me.customPct != null && ' (special rate)'}</p>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="grid grid-products">
        {pk.map((p) => {
          const current = p.key === me.packageKey;
          return (
            <div key={p.key} className="card stack" style={{ padding: 16, outline: current ? '2px solid var(--brand)' : undefined }}>
              <div className="row between"><strong>{p.name}</strong>{p.tag && <span className="badge">{p.tag}</span>}</div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>{p.pct}%</div>
              <div className="small muted">commission on every delivered order</div>
              <div>{p.price ? inr(p.price) : 'Free'}</div>
              {current ? <span className="badge ok">Current plan</span> : p.price > 0 && me.status === 'approved' && (
                <div className="stack" style={{ gap: 6 }}>
                  <button className="btn small" disabled={!!busy} onClick={() => payOnline(p)}>{busy === p.key ? 'Opening…' : 'Pay online'}</button>
                  <button className="btn small outline" disabled={!!busy} onClick={() => { setManual(p); setMsg(null); }}>Paid by UPI / bank</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {me.status !== 'approved' && <p className="small muted">You can upgrade once your account is approved.</p>}
      {manual && (
        <form onSubmit={submitManual} className="card stack" style={{ padding: 16, maxWidth: 520, marginTop: 16 }}>
          <h3 style={{ margin: 0 }}>Upgrade to {manual.name} — {inr(manual.price)}</h3>
          <p className="small" style={{ margin: 0 }}>Pay {inr(manual.price)} to MrsMuraari by UPI or bank transfer, then send the transaction reference and a screenshot.</p>
          <label className="fld"><span className="lbl">UPI / bank transaction reference</span><input required value={ref} onChange={(e) => setRef(e.target.value)} /></label>
          <label className="fld"><span className="lbl">Payment screenshot</span><input type="file" required accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <div className="row"><button className="btn" disabled={!!busy}>{busy ? 'Sending…' : 'Send for approval'}</button><button type="button" className="btn ghost" onClick={() => setManual(null)}>Cancel</button></div>
        </form>
      )}
      {(reqs ?? []).length > 0 && (
        <div className="card" style={{ padding: 16, marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>Upgrade requests</h3>
          {reqs!.map((r) => (
            <div key={r.id} className="row between small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span>{pk.find((p) => p.key === r.packageKey)?.name ?? r.packageKey} · {inr(r.amount)} · {r.gateway === 'razorpay' ? 'Online' : 'UPI/bank'} · {dateTime(r.createdAt)}{r.adminRemarks && <div className="muted">{r.adminRemarks}</div>}</span>
              <span className={`badge ${statusTone(r.status)}`}>{label(r.status)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
