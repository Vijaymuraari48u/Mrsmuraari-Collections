'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, Kpi, FormModal } from '@/components/admin/kit';
import { date, inr, label, statusTone } from '@/lib/format';

export default function Vendor() {
  const { id } = useParams<{ id: string }>();
  const { data: v, error, reload } = useLoad<any>(`admin/vendors/${id}`);
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMsg({ ok: true, text: ok }); reload(); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  if (error) return <div className="alert error">{error}</div>;
  if (!v) return <div className="skeleton" style={{ height: 200 }} />;
  const setStatus = (status: string) => confirm(`Change seller status to ${status}?${status !== 'APPROVED' ? ' Their offers will be deactivated.' : ''}`) && run(() => call(`admin/vendors/${v.id}`, { method: 'PUT', body: { status } }), `Status set to ${status}.`);
  const bank = (v.bankDetails ?? {}) as Record<string, string>;
  return (
    <>
      <PageHead title={v.displayName}>
        <span className={`badge ${statusTone(v.status)}`}>{label(v.status)}</span>
        {v.status !== 'APPROVED' && <button className="btn small" onClick={() => setStatus('APPROVED')}>Approve</button>}
        {v.status === 'APPROVED' && <button className="btn small ghost" onClick={() => setStatus('SUSPENDED')}>Suspend</button>}
        {v.status === 'PENDING' && <button className="btn small ghost" onClick={() => setStatus('REJECTED')}>Reject</button>}
        <button className="btn small outline" onClick={() => setEdit(true)}>Commercial terms</button>
      </PageHead>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="kpis">
        <Kpi label="Gross sales" value={inr(v.finance.grossSales)} /><Kpi label="Commission earned" value={inr(v.finance.commissionPaid)} />
        <Kpi label="Pending payable" value={inr(v.finance.pending)} hint="Within return window" /><Kpi label="Ready to settle" value={inr(v.finance.eligible)} /><Kpi label="Settled" value={inr(v.finance.settled)} />
      </div>
      <div className="two-col">
        <div className="stack">
          <div className="card" style={{ padding: 16 }}>
            <div className="row between"><h3 style={{ margin: 0 }}>Settlements</h3><button className="btn small outline" onClick={() => run(() => call(`admin/vendors/${v.id}/settlements`, { method: 'POST' }), 'Settlement generated from eligible commissions.')}>Generate settlement</button></div>
            <table className="t" style={{ marginTop: 8 }}><thead><tr><th>Period</th><th>Gross</th><th>Commission</th><th>Net payout</th><th>Status</th><th /></tr></thead>
              <tbody>{v.settlements.map((s: any) => (
                <tr key={s.id}><td>{date(s.periodStart)} – {date(s.periodEnd)}</td><td>{inr(s.grossSales)}</td><td>{inr(s.commission)}</td><td><strong>{inr(s.netPayout)}</strong></td><td><span className={`badge ${statusTone(s.status)}`}>{label(s.status)}</span>{s.reference && <div className="small muted">{s.reference}</div>}</td>
                  <td>{s.status === 'draft' && <button className="btn small ghost" onClick={() => run(() => call(`admin/vendors/settlements/${s.id}/approve`, { method: 'POST' }), 'Approved.')}>Approve</button>}
                    {s.status === 'approved' && <button className="btn small ghost" onClick={() => { const ref = prompt('Bank/UTR reference for this payout'); if (ref) run(() => call(`admin/vendors/settlements/${s.id}/paid`, { body: { reference: ref } }), 'Marked paid.'); }}>Mark paid</button>}</td></tr>
              ))}</tbody></table>
          </div>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ marginTop: 0 }}>KYC documents</h3>
            {v.documents.map((d: any) => (
              <div key={d.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                <span>{label(d.docType)} · <span className={`badge ${statusTone(d.status)}`}>{label(d.status)}</span> {d.reviewNote && <span className="small muted">{d.reviewNote}</span>}</span>
                <span className="row"><a className="btn small ghost" href={`/api/admin/vendors/documents/${d.id}/file`} target="_blank" rel="noopener">View</a>
                  <button className="btn small ghost" onClick={() => run(() => call(`admin/vendors/documents/${d.id}`, { method: 'PUT', body: { status: 'approved' } }), 'Document approved.')}>Approve</button>
                  <button className="btn small ghost" onClick={() => { const note = prompt('Reason for rejection'); if (note !== null) run(() => call(`admin/vendors/documents/${d.id}`, { method: 'PUT', body: { status: 'rejected', note } }), 'Document rejected.'); }}>Reject</button></span>
              </div>
            ))}
            {!v.documents.length && <p className="muted small">No documents uploaded.</p>}
          </div>
        </div>
        <div className="stack">
          <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Business</h3>
            {v.legalName}<br />{v.email} · {v.phone}<br />GSTIN: {v.gstin ?? '—'} · PAN: {v.pan ?? '—'}<br />Commission: {Number(v.commissionPct)}% · Settlement: {v.settlementCycle}<br />KYC: {label(v.kycStatus)}</div>
          <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Bank</h3>{Object.keys(bank).length ? Object.entries(bank).map(([k, val]) => <div key={k}>{label(k)}: {String(val)}</div>) : 'Not provided.'}</div>
          <div className="card small" style={{ padding: 16 }}><h3 style={{ marginTop: 0 }}>Users</h3>{v.users.map((u: any) => <div key={u.id}>{u.name} · {u.email}</div>)}</div>
        </div>
      </div>
      {edit && <FormModal title="Commercial terms" initial={{ ...v, commissionPct: Number(v.commissionPct) }} onClose={() => setEdit(false)}
        fields={[{ key: 'commissionPct', label: 'Commission %', type: 'number', required: true }, { key: 'settlementCycle', label: 'Settlement cycle', type: 'select', options: ['weekly', 'biweekly', 'monthly'] },
          { key: 'kycStatus', label: 'KYC status', type: 'select', options: ['pending', 'verified', 'rejected'] }]}
        onSubmit={async (b) => { await call(`admin/vendors/${v.id}`, { method: 'PUT', body: b }); reload(); }} />}
    </>
  );
}
