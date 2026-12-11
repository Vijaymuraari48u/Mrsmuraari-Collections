'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';

type F = { key: string; label: string; type?: 'text' | 'number' | 'bool' | 'textarea' | 'secret'; help?: string };
const GROUPS: Array<{ title: string; fields: F[] }> = [
  { title: 'Store', fields: [
    { key: 'store_name', label: 'Store name' }, { key: 'business_name', label: 'Legal business name (invoices)' }, { key: 'business_gstin', label: 'GSTIN' },
    { key: 'business_address', label: 'Business address (invoices)', type: 'textarea' }, { key: 'admin_notification_email', label: 'Email for new-order alerts' },
  ] },
  { title: 'Checkout & tax', fields: [
    { key: 'cod_enabled', label: 'Cash on delivery available', type: 'bool' }, { key: 'shipping_charge', label: 'Standard shipping charge (₹)', type: 'number' },
    { key: 'free_shipping_threshold', label: 'Free shipping above (₹)', type: 'number', help: '0 = never free' }, { key: 'tax_percent', label: 'Default GST % (when product has none)', type: 'number' },
    { key: 'low_stock_threshold', label: 'Low-stock alert at (units)', type: 'number' }, { key: 'pickup_pincode', label: 'Warehouse pickup PIN code' },
  ] },
  { title: 'Marketplace sellers', fields: [
    { key: 'vendor.return_window_days', label: 'Return window before seller payout (days)', type: 'number' }, { key: 'vendor.commission_gst_pct', label: 'GST on commission (%)', type: 'number' },
    { key: 'vendor.tcs_pct', label: 'TCS deducted (%)', type: 'number' }, { key: 'vendor.allow_unverified_payouts', label: 'Allow payouts before KYC is verified', type: 'bool' },
  ] },
  { title: 'Supplier (dropship)', fields: [
    { key: 'supplier.auto_forward_orders', label: 'Send paid orders to supplier automatically', type: 'bool' }, { key: 'supplier.default_margin_pct', label: 'Default margin on imported products (%)', type: 'number' },
  ] },
  { title: 'Integrations', fields: [{ key: 'bi_api_key', label: 'Reporting API key (BI tools)', type: 'secret', help: 'Stored values are hidden; type a new one to replace it.' }] },
];
const truthy = (v: unknown) => v === '1' || v === 'true' || v === true;

export default function Settings() {
  const { data, reload } = useLoad<Record<string, string | null>>('admin/content/settings');
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setV(Object.fromEntries(Object.entries(data).map(([k, x]) => [k, x ?? '']))); }, [data]);
  if (!data) return <div className="skeleton" style={{ height: 300 }} />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const keys = GROUPS.flatMap((g) => g.fields.map((f) => f.key));
    const values = Object.fromEntries(keys.filter((k) => (v[k] ?? '') !== (data[k] ?? '')).map((k) => [k, v[k] === '' ? null : v[k]]));
    try { const r = await call<{ updated: number }>('admin/content/settings', { method: 'PUT', body: { values } }); setMsg({ ok: true, text: `${r.updated} setting(s) saved.` }); reload(); }
    catch (x) { setMsg({ ok: false, text: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save}>
      <PageHead title="Settings"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></PageHead>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <p className="small muted">Payment gateway, courier, email and AI API keys live in the server environment file (.env), not here. Affiliate settings are on the Affiliates page.</p>
      <div className="stack">
        {GROUPS.map((g) => (
          <div key={g.title} className="card" style={{ padding: 16 }}>
            <h3 style={{ marginTop: 0 }}>{g.title}</h3>
            <div className="grid grid-2">
              {g.fields.map((f) => f.type === 'bool' ? (
                <label key={f.key} className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={truthy(v[f.key])} onChange={(e) => setV({ ...v, [f.key]: e.target.checked ? '1' : '0' })} /> {f.label}</label>
              ) : (
                <div key={f.key} style={f.type === 'textarea' ? { gridColumn: '1 / -1' } : undefined}>
                  <label>{f.label}</label>
                  {f.type === 'textarea' ? <textarea rows={3} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
                    : <input type={f.type === 'number' ? 'number' : f.type === 'secret' ? 'password' : 'text'} step="any" value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} autoComplete="off" />}
                  {f.help && <div className="small muted">{f.help}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </form>
  );
}
