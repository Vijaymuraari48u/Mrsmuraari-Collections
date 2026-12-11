'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { DataTable, PageHead, cell, useLoad, FormModal } from '@/components/admin/kit';
import { inr } from '@/lib/format';

type Tab = 'ready' | 'shipments' | 'ndr' | 'providers' | 'logs' | 'pincodes';

export default function Shipping() {
  const [tab, setTab] = useState<Tab>('ready');
  return (
    <>
      <PageHead title="Shipping" />
      <nav className="tabs">{([['ready', 'Ready to ship'], ['shipments', 'Shipments'], ['ndr', 'NDR / RTO'], ['providers', 'Courier accounts'], ['logs', 'API logs'], ['pincodes', 'PIN codes']] as Array<[Tab, string]>).map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
      {tab === 'ready' && (
        <DataTable endpoint="admin/shipping/ready-to-ship" rowHref={(r) => `/admin/orders/${r.id}`} columns={[
          { key: 'orderNumber', label: 'Order' }, { key: 'createdAt', label: 'Placed', render: cell.date('createdAt') }, { key: 'paymentMethod', label: 'Payment' },
          { key: 'totalAmount', label: 'Total', render: cell.money('totalAmount') }, { key: 'shippingPincode', label: 'PIN' }, { key: 'city', label: 'City', render: (r) => `${r.shipping?.city ?? ''}, ${r.shipping?.state ?? ''}` },
          { key: 'status', label: 'Status', render: cell.badge('status') },
        ]} />
      )}
      {tab === 'shipments' && (
        <DataTable endpoint="admin/shipping/shipments" filters={[{ key: 'awb', label: 'AWB' }, { key: 'status', label: 'Status', type: 'select', options: ['BOOKED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'NDR', 'RTO', 'CANCELLED'] }, { key: 'provider', label: 'Provider', type: 'select', options: ['shiprocket', 'ithink'] }]}
          actions={[{ label: 'Refresh', show: (r) => !r.isCancelled, onClick: async (r, reload) => { await call(`admin/shipping/shipments/${r.id}/sync`, { method: 'POST' }); reload(); } },
            { label: 'Manifest', show: (r) => r.providerCode === 'ithink' && !r.isCancelled && !!r.awbNumber, onClick: async (r, reload) => {
              try { const m = await call<{ manifestUrl: string }>(`admin/shipping/shipments/${r.id}/manifest`, { method: 'POST' }); window.open(m.manifestUrl, '_blank', 'noopener'); reload(); }
              catch (e) { alert(errMsg(e)); } } }]}
          columns={[
            { key: 'order.orderNumber', label: 'Order', render: (r) => <a href={`/admin/orders/${r.orderId}`}><u>{r.order?.orderNumber}</u></a> }, { key: 'providerCode', label: 'Provider' }, { key: 'courierName', label: 'Courier' },
            { key: 'awbNumber', label: 'AWB', render: (r) => r.trackingUrl ? <a href={r.trackingUrl} target="_blank" rel="noopener noreferrer"><u>{r.awbNumber}</u></a> : r.awbNumber }, { key: 'shippingCost', label: 'Cost', render: cell.money('shippingCost') },
            { key: 'status', label: 'Status', render: (r) => <>{cell.badge('status')(r)}{r.isCancelled && <span className="badge bad">Cancelled</span>}</> }, { key: 'lastSyncAt', label: 'Last sync', render: cell.date('lastSyncAt') },
          ]} />
      )}
      {tab === 'ndr' && (
        <DataTable endpoint="admin/shipping/ndr" actions={[{ label: 'Request re-attempt', tone: 'primary', show: (r) => r.providerCode === 'ithink' && r.status === 'NDR', onClick: async (r, reload) => {
            const remarks = prompt('Note for the courier (optional), e.g. "Customer available after 5 pm"'); if (remarks === null) return;
            try { const m = await call<{ message: string }>(`admin/shipping/shipments/${r.id}/reattempt`, { body: { remarks } }); alert(m.message); reload(); } catch (e) { alert(errMsg(e)); } } }]}
          columns={[
          { key: 'order.orderNumber', label: 'Order', render: (r) => <a href={`/admin/orders/${r.orderId}`}><u>{r.order?.orderNumber}</u></a> }, { key: 'customer', label: 'Customer', render: (r) => <>{r.order?.shipping?.name}<div className="small muted">{r.order?.shipping?.phone}</div></> },
          { key: 'awbNumber', label: 'AWB' }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'events', label: 'Latest', render: (r) => r.events?.[0]?.rawStatus ?? '—' },
        ]} />
      )}
      {tab === 'providers' && <Providers />}
      {tab === 'logs' && <DataTable endpoint="admin/shipping/logs" columns={[{ key: 'createdAt', label: 'Time', render: cell.date('createdAt') }, { key: 'providerCode', label: 'Provider' }, { key: 'operation', label: 'Operation' }, { key: 'status', label: 'HTTP' }, { key: 'durationMs', label: 'ms' }, { key: 'isSuccess', label: 'OK', render: cell.bool('isSuccess') }]} />}
      {tab === 'pincodes' && <Pincodes />}
    </>
  );
}

function Providers() {
  const { data, reload } = useLoad<any[]>('admin/shipping/providers');
  const [edit, setEdit] = useState<any>(null);
  return (
    <>
      <div className="small muted" style={{ marginBottom: 8 }}>API keys for couriers are read from the server environment (.env). Here you choose which couriers are active and the default.</div>
      <table className="t card"><thead><tr><th>Courier</th><th>Credentials</th><th>Active</th><th>Default</th><th /></tr></thead>
        <tbody>{(data ?? []).map((p) => (
          <tr key={p.code}><td>{p.name}</td><td>{p.configured ? <span className="badge ok">Set</span> : <span className="badge bad">Missing</span>}</td><td>{p.isActive ? 'Yes' : 'No'}</td><td>{p.isDefault ? '✓' : ''}</td>
            <td><button className="btn small ghost" onClick={() => setEdit(p)}>Edit</button></td></tr>
        ))}</tbody></table>
      {edit && <FormModal title={`Courier: ${edit.name}`} initial={{ ...edit, settings: edit.settings }} onClose={() => setEdit(null)}
        fields={[{ key: 'isActive', label: 'Active', type: 'checkbox' }, { key: 'isDefault', label: 'Default courier', type: 'checkbox' }, { key: 'priority', label: 'Priority (lower first)', type: 'number' },
          { key: 'settings', label: 'Settings JSON (pickup location, pickup pincode, default weight…)', type: 'json' }]}
        onSubmit={async (v) => { await call(`admin/shipping/providers/${edit.code}`, { method: 'PUT', body: v }); reload(); }} />}
    </>
  );
}

function Pincodes() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File | undefined) => {
    if (!f) return; const fd = new FormData(); fd.append('file', f); setBusy(true); setMsg(null);
    try { const r = await call<any>('admin/shipping/pincodes/import', { form: fd }); setMsg({ ok: true, text: `Imported ${r.inserted} rows, skipped ${r.skipped}.` }); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="card stack" style={{ padding: 16, maxWidth: 640 }}>
      <p>Upload the India Post PIN code directory CSV (from data.gov.in). Used for city/state auto-fill at checkout. Re-uploading is safe.</p>
      <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
      {busy && <p className="muted">Importing… this can take a few minutes for the full file.</p>}
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <p className="small muted">Check a PIN code: <PinCheck /></p>
    </div>
  );
}
function PinCheck() {
  const [pin, setPin] = useState(''); const [r, setR] = useState<string>('');
  return <span className="row"><input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ width: 100 }} /><button type="button" className="btn small outline" onClick={async () => { try { const x = await call<any>(`shipping/pincode/${pin}`); setR(x ? `${x.city ?? x.district ?? ''}, ${x.state ?? ''}` : 'Not found'); } catch (e) { setR(errMsg(e)); } }}>Look up</button>{r}</span>;
}
void inr;
