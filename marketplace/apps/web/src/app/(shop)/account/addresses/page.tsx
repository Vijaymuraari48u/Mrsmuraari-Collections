'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { Address, INDIAN_STATES } from '@/lib/types';

const BLANK = { label: 'Home', firstName: '', lastName: '', phone: '', addressLine: '', addressLine2: '', landmark: '', city: '', state: '', pincode: '', isDefault: false };

export default function Addresses() {
  const [list, setList] = useState<Address[] | null>(null);
  const [edit, setEdit] = useState<(typeof BLANK & { id?: number }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => call<Address[]>('account/addresses').then(setList).catch((e) => setErr(errMsg(e)));
  useEffect(() => { load(); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return; setErr(null);
    try { await call(edit.id ? `account/addresses/${edit.id}` : 'account/addresses', { method: edit.id ? 'PUT' : 'POST', body: edit }); setEdit(null); load(); } catch (x) { setErr(errMsg(x)); }
  };
  const del = async (id: number) => { if (confirm('Delete this address?')) { await call(`account/addresses/${id}`, { method: 'DELETE' }).catch((x) => setErr(errMsg(x))); load(); } };
  const makeDefault = async (id: number) => { await call(`account/addresses/${id}/default`, { method: 'POST' }).catch((x) => setErr(errMsg(x))); load(); };
  const bind = (k: keyof typeof BLANK) => ({ value: String(edit?.[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => edit && setEdit({ ...edit, [k]: k === 'pincode' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value }) });

  return (
    <div className="stack">
      {err && <div className="alert error">{err}</div>}
      {!edit && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setEdit({ ...BLANK })}>+ Add address</button>}
      {edit && (
        <form onSubmit={save} className="card grid grid-2" style={{ padding: 16 }}>
          <label className="fld"><span className="lbl">Label</span><select {...bind('label')}><option>Home</option><option>Work</option><option>Other</option></select></label>
          <label className="fld"><span className="lbl">Mobile</span><input required type="tel" {...bind('phone')} /></label>
          <label className="fld"><span className="lbl">First name</span><input required {...bind('firstName')} /></label>
          <label className="fld"><span className="lbl">Last name</span><input {...bind('lastName')} /></label>
          <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Address</span><input required {...bind('addressLine')} /></label>
          <label className="fld"><span className="lbl">Address line 2</span><input {...bind('addressLine2')} /></label>
          <label className="fld"><span className="lbl">Landmark</span><input {...bind('landmark')} /></label>
          <label className="fld"><span className="lbl">PIN code</span><input required inputMode="numeric" {...bind('pincode')} /></label>
          <label className="fld"><span className="lbl">City</span><input required {...bind('city')} /></label>
          <label className="fld"><span className="lbl">State</span><select required {...bind('state')}><option value="">Select</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} /> Make default</label>
          <div className="row" style={{ gridColumn: '1 / -1' }}><button className="btn">Save address</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      <div className="grid grid-2">
        {list?.map((a) => (
          <div key={a.id} className="card stack" style={{ padding: 14 }}>
            <div className="row between"><strong>{a.label ?? 'Address'}</strong>{a.isDefault && <span className="badge">Default</span>}</div>
            <div className="small">{a.recipientName}<br />{[a.addressLine, a.addressLine2, a.landmark].filter(Boolean).join(', ')}<br />{[a.city, a.state, a.pincode].filter(Boolean).join(', ')}<br />{a.phone}</div>
            <div className="row">
              <button className="btn small outline" onClick={() => setEdit({ ...BLANK, ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? ''])), isDefault: a.isDefault, id: a.id } as typeof BLANK & { id: number })}>Edit</button>
              {!a.isDefault && <button className="btn small ghost" onClick={() => makeDefault(a.id)}>Make default</button>}
              <button className="btn small ghost" onClick={() => del(a.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
      {list && !list.length && !edit && <p className="muted">No saved addresses yet.</p>}
    </div>
  );
}
