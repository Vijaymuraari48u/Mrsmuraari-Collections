'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { DataTable, PageHead, cell, useLoad } from '@/components/admin/kit';
import { inr } from '@/lib/format';

type Tab = 'browse' | 'products' | 'orders' | 'runs' | 'logs';

export default function Suppliers() {
  const { data: list } = useLoad<any[]>('admin/suppliers');
  const [sid, setSid] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('browse');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = list?.find((x) => x.id === sid) ?? list?.[0];
  const id = s?.id;
  const run = async (fn: () => Promise<any>, ok: (r: any) => string) => { setMsg(null); try { setMsg({ ok: true, text: ok(await fn()) }); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  if (!list) return <div className="skeleton" style={{ height: 200 }} />;
  return (
    <>
      <PageHead title="Suppliers">
        {list.length > 1 && <select value={id} onChange={(e) => setSid(Number(e.target.value))} style={{ width: 'auto' }}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        {id && <button className="btn small outline" onClick={() => run(() => call(`admin/suppliers/${id}/test`, { method: 'POST' }), (r) => r.message)}>Test connection</button>}
        {id && <button className="btn small" onClick={() => run(() => call(`admin/suppliers/${id}/sync`, { method: 'POST' }), (r) => `Sync finished: ${JSON.stringify(r).slice(0, 160)}`)}>Sync prices & stock now</button>}
      </PageHead>
      {s && <div className="small muted" style={{ marginBottom: 10 }}>{s.name} · adapter {s.adapter} · {s.configured ? 'API credentials set' : <strong style={{ color: 'var(--bad)' }}>API credentials missing (SHESCALE_API_BASE_URL / SHESCALE_API_KEY)</strong>} · {s._count.products} products · {s._count.orders} orders</div>}
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <nav className="tabs">{(['browse', 'products', 'orders', 'runs', 'logs'] as Tab[]).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{{ browse: 'Browse catalogue', products: 'Imported products', orders: 'Supplier orders', runs: 'Sync runs', logs: 'API logs' }[t]}</button>)}</nav>
      {id && tab === 'browse' && <Browse id={id} onMsg={setMsg} />}
      {id && tab === 'products' && (
        <DataTable endpoint={`admin/suppliers/${id}/products`}
          filters={[{ key: 'approval', label: 'Approval', type: 'select', options: ['pending', 'approved', 'rejected'] }, { key: 'sync', label: 'Sync', type: 'select', options: ['ok', 'error', 'disabled'] }]}
          actions={[
            { label: 'Approve', tone: 'primary', show: (r) => r.approvalStatus !== 'approved', onClick: async (r, reload) => {
              const price = prompt(`Selling price for this product (cost ${inr(r.supplierCost)}). Leave blank to use the margin rule.`, String(r.sellingPrice ?? ''));
              if (price === null) return;
              const cat = prompt('Category ID to list it under (optional)');
              await call(`admin/suppliers/products/${r.id}/approve`, { body: { sellingPrice: price ? Number(price) : undefined, categoryId: cat ? Number(cat) : undefined } }); reload();
            } },
            { label: 'Reject', tone: 'danger', show: (r) => r.approvalStatus === 'pending', onClick: async (r, reload) => { await call(`admin/suppliers/products/${r.id}/reject`, { method: 'POST' }); reload(); } },
          ]}
          columns={[
            { key: 'externalId', label: 'Supplier ID' }, { key: 'product', label: 'Product', render: (r) => r.product ? <a href={`/admin/products/${r.product.id}`}><u>{r.product.name}</u></a> : <span className="muted">not listed</span> },
            { key: 'supplierCost', label: 'Cost', render: cell.money('supplierCost') }, { key: 'sellingPrice', label: 'Selling', render: cell.money('sellingPrice') },
            { key: 'stock', label: 'Stock' }, { key: 'variants', label: 'Variants', render: (r) => r.variants?.length ?? 0 },
            { key: 'approvalStatus', label: 'Approval', render: cell.badge('approvalStatus') }, { key: 'syncStatus', label: 'Sync', render: (r) => <>{cell.badge('syncStatus')(r)}{r.syncError && <div className="small" style={{ color: 'var(--bad)' }}>{r.syncError}</div>}</> },
            { key: 'lastSyncedAt', label: 'Last sync', render: cell.date('lastSyncedAt') },
          ]} />
      )}
      {tab === 'orders' && (
        <DataTable endpoint="admin/suppliers/orders/all" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'submitted', 'failed', 'shipped', 'delivered', 'cancelled'] }]}
          actions={[
            { label: 'Retry', show: (r) => ['failed', 'pending'].includes(r.status), onClick: async (r, reload) => { await call(`admin/suppliers/orders/${r.orderId}/forward`, { method: 'POST' }); reload(); } },
            { label: 'Track', show: (r) => !!r.externalOrderId, onClick: async (r, reload) => { await call(`admin/suppliers/orders/track/${r.id}`, { method: 'POST' }); reload(); } },
          ]}
          columns={[
            { key: 'order.orderNumber', label: 'Order', render: (r) => <a href={`/admin/orders/${r.orderId}`}><u>{r.order?.orderNumber}</u></a> }, { key: 'externalOrderId', label: 'Supplier order' },
            { key: 'supplierTotal', label: 'Cost', render: cell.money('supplierTotal') }, { key: 'status', label: 'Status', render: (r) => <>{cell.badge('status')(r)}{r.errorMessage && <div className="small" style={{ color: 'var(--bad)' }}>{r.errorMessage}</div>}</> },
            { key: 'awbNumber', label: 'AWB', render: (r) => r.trackingUrl ? <a href={r.trackingUrl} target="_blank" rel="noopener noreferrer"><u>{r.awbNumber}</u></a> : r.awbNumber ?? '—' }, { key: 'createdAt', label: 'Created', render: cell.date('createdAt') },
          ]} />
      )}
      {id && tab === 'runs' && <DataTable endpoint={`admin/suppliers/${id}/sync-runs`} columns={[{ key: 'startedAt', label: 'Started', render: cell.date('startedAt') }, { key: 'trigger', label: 'Trigger' }, { key: 'action', label: 'Action' }, { key: 'productsChecked', label: 'Products' }, { key: 'priceChanges', label: 'Price changes' }, { key: 'stockChanges', label: 'Stock changes' }, { key: 'errorsCount', label: 'Errors' }, { key: 'completedAt', label: 'Completed', render: cell.date('completedAt') }]} />}
      {id && tab === 'logs' && <DataTable endpoint={`admin/suppliers/${id}/logs`} columns={[{ key: 'createdAt', label: 'Time', render: cell.date('createdAt') }, { key: 'method', label: 'Method' }, { key: 'endpoint', label: 'Endpoint' }, { key: 'responseStatus', label: 'Status' }, { key: 'durationMs', label: 'ms' }, { key: 'errorMessage', label: 'Error' }]} />}
    </>
  );
}

function Browse({ id, onMsg }: { id: number; onMsg: (m: { ok: boolean; text: string } | null) => void }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(''); const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [margin, setMargin] = useState({ marginType: 'percent', marginValue: 40, autoApprove: false });
  const { data, error, loading, reload } = useLoad<any>(`admin/suppliers/${id}/catalog`, { query: { page, limit: 24, search: q } });
  const importSel = async () => {
    try { const r = await call<any>(`admin/suppliers/${id}/import`, { body: { externalIds: sel, ...margin, marginValue: Number(margin.marginValue) } }); onMsg({ ok: true, text: `Imported ${r.imported ?? sel.length} product(s). ${margin.autoApprove ? 'They are live.' : 'Approve them in “Imported products”.'}` }); setSel([]); reload(); }
    catch (e) { onMsg({ ok: false, text: errMsg(e) }); }
  };
  return (
    <div className="stack">
      <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(search); }}><input type="search" placeholder="Search supplier catalogue" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: 320 }} /><button className="btn small">Search</button></form>
      {error && <div className="alert error">{error}</div>}
      {sel.length > 0 && (
        <div className="card row" style={{ padding: 10, flexWrap: 'wrap' }}>
          <strong>{sel.length} selected</strong>
          <select value={margin.marginType} onChange={(e) => setMargin({ ...margin, marginType: e.target.value })} style={{ width: 'auto' }}><option value="percent">Margin %</option><option value="fixed">Margin ₹</option></select>
          <input type="number" value={margin.marginValue} onChange={(e) => setMargin({ ...margin, marginValue: Number(e.target.value) })} style={{ width: 90 }} />
          <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={margin.autoApprove} onChange={(e) => setMargin({ ...margin, autoApprove: e.target.checked })} /> List immediately</label>
          <button className="btn small" onClick={importSel}>Import selected</button>
        </div>
      )}
      <div className="grid grid-products">
        {(data?.items ?? []).map((i: any) => (
          <label key={i.externalId} className="pcard" style={{ cursor: i.imported ? 'default' : 'pointer', outline: sel.includes(i.externalId) ? '2px solid var(--brand)' : undefined }}>
            <div className="img">{i.images?.[0] && <img src={i.images[0]} alt="" loading="lazy" />}</div>
            <div className="body">
              <div className="row"><input type="checkbox" style={{ width: 'auto' }} disabled={!!i.imported} checked={sel.includes(i.externalId)} onChange={(e) => setSel(e.target.checked ? [...sel, i.externalId] : sel.filter((x) => x !== i.externalId))} /><span className="name">{i.name}</span></div>
              <div className="small">Cost {inr(i.cost)}{i.mrp ? ` · MRP ${inr(i.mrp)}` : ''} · Stock {i.stock}</div>
              <div className="small muted">{i.categoryName} · {i.variants?.length ?? 0} variants</div>
              {i.imported && <span className="badge ok">Imported ({i.imported.approvalStatus ?? 'yes'})</span>}
            </div>
          </label>
        ))}
      </div>
      {loading && <p className="muted">Loading…</p>}
      {data && <div className="row"><button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span className="small">Page {page} of {data.lastPage ?? '?'}</span><button className="btn small outline" disabled={data.lastPage && page >= data.lastPage} onClick={() => setPage(page + 1)}>Next</button></div>}
    </div>
  );
}
