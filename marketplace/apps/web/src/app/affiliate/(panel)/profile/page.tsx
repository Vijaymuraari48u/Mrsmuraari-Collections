'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';
import { label, statusTone } from '@/lib/format';

export default function AffiliateProfile() {
  const { data: me, reload } = useLoad<any>('affiliate/me');
  const [f, setF] = useState<any>(null);
  const [pay, setPay] = useState<any>({ payoutMethod: 'upi', upiId: '', bankHolder: '', bankAccount: '', bankIfsc: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!me) return;
    const ad = me.address ?? {};
    setF({ firstName: me.firstName ?? me.name.split(' ')[0] ?? '', lastName: me.lastName ?? me.name.split(' ').slice(1).join(' '), phone: me.phone ?? '', socialLink: me.socialLink ?? '', gender: me.gender ?? '', pan: me.pan ?? '',
      address: { line1: ad.line1 ?? '', line2: ad.line2 ?? '', city: ad.city ?? '', state: ad.state ?? '', pinCode: ad.pinCode ?? '' } });
    setPay((p: any) => ({ ...p, payoutMethod: me.payoutMethod ?? 'upi', upiId: me.upiId ?? '', bankHolder: me.bankHolder ?? '', bankIfsc: me.bankIfsc ?? '' }));
  }, [me]);
  if (!me || !f) return <div className="skeleton" style={{ height: 240 }} />;
  const run = async (body: unknown, ok: string) => { setMsg(null); try { await call('affiliate/me', { method: 'PUT', body }); setMsg({ ok: true, text: ok }); reload(); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); } };
  const photo = async (file: File | undefined) => { if (!file) return; const fd = new FormData(); fd.append('file', file); try { await call('affiliate/me/photo', { form: fd }); reload(); } catch (x) { setMsg({ ok: false, text: errMsg(x) }); } };
  const ad = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, address: { ...f.address, [k]: e.target.value } });
  return (
    <>
      <PageHead title="Profile & payout"><span className={`badge ${statusTone(me.status)}`}>{label(me.status)}</span></PageHead>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="stack">
        <form className="card grid grid-2" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); run(f, 'Profile saved.'); }}>
          <div className="row" style={{ gridColumn: '1 / -1' }}>
            {me.photoUrl ? <img src={me.photoUrl} alt="" width={64} height={64} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#eee' }} />}
            <label className="btn small outline" style={{ cursor: 'pointer' }}>Change photo<input type="file" accept="image/*" hidden onChange={(e) => photo(e.target.files?.[0])} /></label>
            <span className="small muted">Email: {me.email} · Code: <strong>{me.couponCode}</strong></span>
          </div>
          <label className="fld"><span className="lbl">First name</span><input required value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Last name</span><input value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Mobile</span><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Gender</span><select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}><option value="">—</option><option>Female</option><option>Male</option><option>Other</option></select></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Social profile link</span><input value={f.socialLink} onChange={(e) => setF({ ...f, socialLink: e.target.value })} /></label>
          <label className="fld"><span className="lbl">PAN (needed for payouts above tax limits)</span><input maxLength={10} value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} /></label>
          <div />
          <label className="fld"><span className="lbl">Address line 1</span><input value={f.address.line1} onChange={ad('line1')} /></label>
          <label className="fld"><span className="lbl">Address line 2</span><input value={f.address.line2} onChange={ad('line2')} /></label>
          <label className="fld"><span className="lbl">City</span><input value={f.address.city} onChange={ad('city')} /></label>
          <label className="fld"><span className="lbl">State</span><input value={f.address.state} onChange={ad('state')} /></label>
          <label className="fld"><span className="lbl">PIN code</span><input inputMode="numeric" maxLength={6} value={f.address.pinCode} onChange={ad('pinCode')} /></label>
          <div style={{ alignSelf: 'end', textAlign: 'right' }}><button className="btn">Save profile</button></div>
        </form>
        <form className="card grid grid-2" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); run(pay.payoutMethod === 'upi' ? { payoutMethod: 'upi', upiId: pay.upiId } : { payoutMethod: 'bank', bankHolder: pay.bankHolder, bankAccount: pay.bankAccount, bankIfsc: pay.bankIfsc }, 'Payout details saved.'); }}>
          <h3 style={{ margin: 0, gridColumn: '1 / -1' }}>Where should we pay you?</h3>
          <div style={{ gridColumn: '1 / -1' }} className="row">
            <label className="row" style={{ fontWeight: 400 }}><input type="radio" style={{ width: 'auto' }} checked={pay.payoutMethod === 'upi'} onChange={() => setPay({ ...pay, payoutMethod: 'upi' })} /> UPI</label>
            <label className="row" style={{ fontWeight: 400 }}><input type="radio" style={{ width: 'auto' }} checked={pay.payoutMethod === 'bank'} onChange={() => setPay({ ...pay, payoutMethod: 'bank' })} /> Bank account</label>
          </div>
          {pay.payoutMethod === 'upi' ? (
            <label className="fld"><span className="lbl">UPI ID</span><input required placeholder="name@bank" value={pay.upiId} onChange={(e) => setPay({ ...pay, upiId: e.target.value.trim() })} /></label>
          ) : (<>
            <label className="fld"><span className="lbl">Account holder</span><input required value={pay.bankHolder} onChange={(e) => setPay({ ...pay, bankHolder: e.target.value })} /></label>
            <div><label>Account number {me.bankAccount && <span className="muted small">(saved: {me.bankAccount})</span>}</label><input required inputMode="numeric" value={pay.bankAccount} onChange={(e) => setPay({ ...pay, bankAccount: e.target.value.replace(/\D/g, '') })} /></div>
            <label className="fld"><span className="lbl">IFSC</span><input required maxLength={11} value={pay.bankIfsc} onChange={(e) => setPay({ ...pay, bankIfsc: e.target.value.toUpperCase() })} /></label>
          </>)}
          <div style={{ alignSelf: 'end', textAlign: 'right' }}><button className="btn outline">Save payout details</button></div>
        </form>
      </div>
    </>
  );
}
