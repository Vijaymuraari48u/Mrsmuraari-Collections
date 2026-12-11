'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';
import { date, label, statusTone } from '@/lib/format';

const DOCS: Array<[string, string]> = [['gst_certificate', 'GST certificate'], ['pan_card', 'PAN card'], ['cancelled_cheque', 'Cancelled cheque'], ['address_proof', 'Address proof'], ['other', 'Other']];

export default function VendorProfile() {
  const { data: me, reload } = useLoad<any>('vendor/me');
  const [f, setF] = useState<any>(null);
  const [bank, setBank] = useState({ holder: '', account: '', ifsc: '' });
  const [docType, setDocType] = useState('gst_certificate');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (me) setF({ displayName: me.displayName, legalName: me.legalName ?? '', phone: me.phone ?? '', gstin: me.gstin ?? '', pan: me.pan ?? '', address: typeof me.address === 'string' ? me.address : me.address?.text ?? '' }); }, [me]);
  if (!me || !f) return <div className="skeleton" style={{ height: 240 }} />;
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, text: ok }); reload(); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  const upload = (file: File | undefined) => { if (!file) return; const fd = new FormData(); fd.append('file', file); fd.append('docType', docType); run(() => call('vendor/documents', { form: fd }), 'Document uploaded for review.'); };
  return (
    <>
      <PageHead title="Business, bank & KYC"><span className={`badge ${statusTone(me.status)}`}>Account {label(me.status)}</span><span className={`badge ${statusTone(me.kycStatus)}`}>KYC {label(me.kycStatus)}</span></PageHead>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="stack">
        <form className="card grid grid-2" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); run(() => call('vendor/me', { method: 'PUT', body: { ...f, address: { text: f.address } } }), 'Business details saved.'); }}>
          <h3 style={{ margin: 0, gridColumn: '1 / -1' }}>Business details</h3>
          <label className="fld"><span className="lbl">Store name</span><input required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Legal business name</span><input value={f.legalName} onChange={(e) => setF({ ...f, legalName: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Phone</span><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Email (login)</span><input value={me.email} disabled /></label>
          <label className="fld"><span className="lbl">GSTIN</span><input value={f.gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
          <label className="fld"><span className="lbl">PAN</span><input value={f.pan} maxLength={10} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Pickup / business address</span><textarea rows={3} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
          <div className="small muted">Commission: {Number(me.commissionPct)}% · Payout cycle: {me.settlementCycle}</div>
          <div style={{ textAlign: 'right' }}><button className="btn">Save details</button></div>
        </form>

        <form className="card grid grid-2" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); if (confirm('Changing bank details pauses payouts until we re-verify them. Continue?')) run(() => call('vendor/me', { method: 'PUT', body: { bank } }), 'Bank details saved. We will verify them before your next payout.'); }}>
          <h3 style={{ margin: 0, gridColumn: '1 / -1' }}>Bank account for payouts</h3>
          <div style={{ gridColumn: '1 / -1' }} className="small">Current: {me.bankDetails ? `${me.bankDetails.holder} · ${me.bankDetails.account} · ${me.bankDetails.ifsc}` : 'not added yet'}</div>
          <label className="fld"><span className="lbl">Account holder name</span><input required value={bank.holder} onChange={(e) => setBank({ ...bank, holder: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Account number</span><input required inputMode="numeric" value={bank.account} onChange={(e) => setBank({ ...bank, account: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="fld"><span className="lbl">IFSC</span><input required maxLength={11} value={bank.ifsc} onChange={(e) => setBank({ ...bank, ifsc: e.target.value.toUpperCase() })} /></label>
          <div style={{ alignSelf: 'end', textAlign: 'right' }}><button className="btn outline">{me.bankDetails ? 'Replace bank account' : 'Add bank account'}</button></div>
        </form>

        <div className="card stack" style={{ padding: 16 }}>
          <h3 style={{ margin: 0 }}>KYC documents</h3>
          <p className="small muted" style={{ margin: 0 }}>PDF, JPG or PNG up to 5 MB. Documents are private: only MrsMuraari admins can view them.</p>
          <div className="row"><select aria-label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)} style={{ width: 'auto' }}>{DOCS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input type="file" aria-label="Upload document" accept=".pdf,image/jpeg,image/png" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></div>
          {(me.documents ?? []).map((d: any) => (
            <div key={d.id} className="row between small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span>{DOCS.find(([v]) => v === d.docType)?.[1] ?? d.docType} · uploaded {date(d.createdAt)}</span>
              <span><span className={`badge ${statusTone(d.status)}`}>{label(d.status)}</span>{d.reviewNote && <span className="muted"> {d.reviewNote}</span>}</span>
            </div>
          ))}
          {!(me.documents ?? []).length && <p className="small muted">No documents uploaded yet.</p>}
        </div>
      </div>
    </>
  );
}
