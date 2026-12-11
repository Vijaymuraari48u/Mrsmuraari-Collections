'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { DataTable, PageHead, Crud, Kpi, cell, useLoad } from '@/components/admin/kit';
import { inr } from '@/lib/format';

type Tab = 'affiliates' | 'commissions' | 'withdrawals' | 'packages' | 'announcements' | 'settings';
const TABS: Array<[Tab, string]> = [['affiliates', 'Affiliates'], ['commissions', 'Commissions'], ['withdrawals', 'Payouts'], ['packages', 'Package requests'], ['announcements', 'Announcements'], ['settings', 'Settings & packages']];

export default function Affiliates() {
  const [tab, setTab] = useState<Tab>('affiliates');
  const { data: an } = useLoad<any>('admin/affiliates/analytics');
  return (
    <>
      <PageHead title="Affiliates"><button className="btn small outline" onClick={async () => { const r = await call<{ credited: number }>('admin/affiliates/release-wallet', { method: 'POST' }); alert(`${r.credited} commission(s) released to wallets.`); }}>Release matured commissions</button></PageHead>
      {an && <div className="kpis">
        {an.byStatus.map((s: any) => <Kpi key={s.status} label={`${s.status} affiliates`} value={s._count._all} />)}
        <Kpi label="Attributed sales" value={inr(an.totals._sum.eligibleValue)} hint={`${an.totals._count._all} orders`} />
        <Kpi label="Commission owed/earned" value={inr(an.totals._sum.commissionAmount)} />
      </div>}
      <nav className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>

      {tab === 'affiliates' && (
        <DataTable endpoint="admin/affiliates" rowHref={(r) => `/admin/affiliates/${r.id}`}
          filters={[{ key: 'q', label: 'Name, email, phone, coupon' }, { key: 'status', label: 'Status', type: 'select', options: ['pending', 'approved', 'suspended', 'rejected'] }]}
          actions={[
            { label: 'Approve', show: (r) => r.status !== 'approved', onClick: async (r, reload) => { await call(`admin/affiliates/${r.id}`, { method: 'PUT', body: { status: 'approved' } }); reload(); } },
            { label: 'Suspend', show: (r) => r.status === 'approved', onClick: async (r, reload) => { if (confirm('Suspend this affiliate? Their coupon stops working.')) { await call(`admin/affiliates/${r.id}`, { method: 'PUT', body: { status: 'suspended' } }); reload(); } } },
          ]}
          columns={[
            { key: 'name', label: 'Affiliate', render: (r) => <>{r.name}<div className="small muted">{r.email} · {r.phone}</div></> },
            { key: 'couponCode', label: 'Coupon / ref code', render: (r) => <code>{r.couponCode}</code> }, { key: 'packageKey', label: 'Package' },
            { key: 'orders', label: 'Orders', render: (r) => r._count?.commissions ?? 0 }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Joined', render: cell.date('createdAt') },
          ]} />
      )}
      {tab === 'commissions' && (
        <DataTable endpoint="admin/affiliates/commissions"
          filters={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'verified', 'returned', 'cancelled', 'rejected'] }, { key: 'affiliateId', label: 'Affiliate ID' }]}
          actions={[
            { label: 'Verify', show: (r) => r.status === 'pending', onClick: async (r, reload) => { await call(`admin/affiliates/commissions/${r.id}`, { method: 'PUT', body: { status: 'verified' } }); reload(); } },
            { label: 'Reject', show: (r) => ['pending', 'verified'].includes(r.status), onClick: async (r, reload) => { const notes = prompt('Reason'); if (notes !== null) { await call(`admin/affiliates/commissions/${r.id}`, { method: 'PUT', body: { status: 'rejected', notes } }); reload(); } } },
            { label: 'Reassign', onClick: async (r, reload) => { const id = prompt('Move this commission to affiliate ID:'); if (id && /^\d+$/.test(id)) { await call(`admin/affiliates/commissions/${r.id}`, { method: 'PUT', body: { affiliateId: Number(id) } }); reload(); } } },
          ]}
          columns={[
            { key: 'orderRef', label: 'Order', render: (r) => r.orderId ? <a href={`/admin/orders/${r.orderId}`}><u>{r.orderRef}</u></a> : r.orderRef },
            { key: 'affiliate.name', label: 'Affiliate', render: (r) => <>{r.affiliate?.name}<div className="small muted">{r.affiliate?.couponCode}</div></> },
            { key: 'customerName', label: 'Customer' }, { key: 'eligibleValue', label: 'Eligible value', render: cell.money('eligibleValue') },
            { key: 'commissionPct', label: '%' }, { key: 'commissionAmount', label: 'Commission', render: cell.money('commissionAmount') },
            { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'orderDate', label: 'Date', render: cell.date('orderDate') },
          ]} />
      )}
      {tab === 'withdrawals' && (
        <DataTable endpoint="admin/affiliates/withdrawals" filters={[{ key: 'status', label: 'Status', type: 'select', options: ['pending', 'processing', 'paid', 'rejected', 'failed'] }]}
          actions={[
            { label: 'Mark paid', tone: 'primary', show: (r) => ['pending', 'processing', 'failed'].includes(r.status), onClick: async (r, reload) => { const ref = prompt(`Paid ${inr(r.amount)} to ${r.payTo ?? r.payAccount ?? ''}? Enter UTR/reference:`); if (ref) { await call(`admin/affiliates/withdrawals/${r.id}/pay`, { body: { reference: ref } }); reload(); } } },
            { label: 'Reject', tone: 'danger', show: (r) => r.status === 'pending', onClick: async (r, reload) => { const reason = prompt('Reason (shown to the affiliate). Amount is returned to their wallet.'); if (reason) { await call(`admin/affiliates/withdrawals/${r.id}/reject`, { body: { reason } }); reload(); } } },
          ]}
          columns={[
            { key: 'affiliate', label: 'Affiliate', render: (r) => <>{r.affiliate?.name ?? `#${r.affiliateId}`}<div className="small muted">{r.affiliate?.email}</div></> },
            { key: 'amount', label: 'Amount', render: cell.money('amount') },
            { key: 'payTo', label: 'Pay to', render: (r) => <span className="small">{r.payMethod === 'upi' ? `UPI ${r.payTo}` : `${r.payHolder ?? ''} ${r.payAccount ?? ''} ${r.payIfsc ?? ''}`}</span> },
            { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'reference', label: 'Reference', render: (r) => r.reference ?? r.reason ?? r.lastError ?? '—' }, { key: 'createdAt', label: 'Requested', render: cell.date('createdAt') },
          ]} />
      )}
      {tab === 'packages' && (
        <DataTable endpoint="admin/affiliates/package-requests" filters={[{ key: 'status', label: 'Status', type: 'select', options: [['awaiting_approval', 'Awaiting approval (UPI / bank)'], ['pending', 'Online payment started'], ['activated', 'Activated'], ['approved', 'Approved'], ['rejected', 'Rejected']] }]}
          actions={[
            { label: 'Approve', tone: 'primary', show: (r) => !['approved', 'rejected', 'activated'].includes(r.status), onClick: async (r, reload) => { await call(`admin/affiliates/package-requests/${r.id}/decide`, { body: { approve: true } }); reload(); } },
            { label: 'Reject', tone: 'danger', show: (r) => !['approved', 'rejected', 'activated'].includes(r.status), onClick: async (r, reload) => { const remarks = prompt('Remarks'); if (remarks !== null) { await call(`admin/affiliates/package-requests/${r.id}/decide`, { body: { approve: false, remarks } }); reload(); } } },
          ]}
          columns={[
            { key: 'affiliate', label: 'Affiliate', render: (r) => r.affiliate?.name ?? `#${r.affiliateId}` }, { key: 'packageKey', label: 'Package' }, { key: 'amount', label: 'Amount', render: cell.money('amount') },
            { key: 'method', label: 'Method', render: (r) => `${r.gateway ?? ''} ${r.method ?? ''}` }, { key: 'paymentRef', label: 'Payment ref' },
            { key: 'proofPath', label: 'Proof', render: (r) => r.proofPath ? <a href={`/api/admin/affiliates/package-requests/${r.id}/proof`} target="_blank" rel="noopener">View proof</a> : '—' },
            { key: 'gatewayVerified', label: 'Gateway verified', render: cell.bool('gatewayVerified') }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Date', render: cell.date('createdAt') },
          ]} />
      )}
      {tab === 'announcements' && (
        <Crud title="Announcements" endpoint="admin/affiliates/announcements"
          fields={[{ key: 'title', label: 'Title', required: true }, { key: 'status', label: 'Status', type: 'select', options: ['published', 'draft'] },
            { key: 'message', label: 'Message', type: 'textarea', required: true }, { key: 'imageUrl', label: 'Image URL' }, { key: 'ctaText', label: 'Button text' }, { key: 'ctaUrl', label: 'Button link' },
            { key: 'targetType', label: 'Audience', type: 'select', options: [['all', 'All affiliates'], ['tiers', 'Specific packages'], ['ids', 'Specific affiliates']] },
            { key: 'targetTiers', label: 'Packages (comma separated keys)', type: 'tags' }, { key: 'targetIds', label: 'Affiliate IDs (comma separated)', type: 'tags' },
            { key: 'isPinned', label: 'Pinned', type: 'checkbox' }, { key: 'publishedAt', label: 'Publish at', type: 'datetime' }, { key: 'expiresAt', label: 'Expires at', type: 'datetime' }]}
          columns={[{ key: 'title', label: 'Title' }, { key: 'targetType', label: 'Audience' }, { key: 'status', label: 'Status', render: cell.badge('status') },
            { key: 'reads', label: 'Read by', render: (r) => r._count?.reads ?? 0 }, { key: 'isPinned', label: 'Pinned' }, { key: 'publishedAt', label: 'Published', render: cell.date('publishedAt') }]} />
      )}
      {tab === 'settings' && <AffiliateSettings />}
    </>
  );
}

function AffiliateSettings() {
  const { data: cfg, setData } = useLoad<any>('admin/affiliates/settings');
  const { data: pk } = useLoad<any[]>('admin/affiliates/packages');
  const [pkgs, setPkgs] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (pk) setPkgs(pk); }, [pk]);
  if (!cfg) return <div className="skeleton" style={{ height: 160 }} />;
  const save = async () => { try { setData(await call('admin/affiliates/settings', { method: 'PUT', body: { ...cfg, discountPct: Number(cfg.discountPct), verificationDays: Number(cfg.verificationDays), minWithdrawal: Number(cfg.minWithdrawal) } })); setMsg({ ok: true, text: 'Settings saved.' }); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  const savePk = async () => { try { await call('admin/affiliates/packages', { method: 'PUT', body: { packages: pkgs.map((p) => ({ ...p, pct: Number(p.pct), price: Number(p.price) })) } }); setMsg({ ok: true, text: 'Packages saved.' }); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } };
  return (
    <div className="stack">
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <div className="card grid grid-2" style={{ padding: 16 }}>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={!!cfg.enabled} onChange={(e) => setData({ ...cfg, enabled: e.target.checked })} /> Affiliate programme enabled</label>
        <label className="fld"><span className="lbl">Customer discount with affiliate coupon (%)</span><input type="number" value={cfg.discountPct} onChange={(e) => setData({ ...cfg, discountPct: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Days after delivery before commission is withdrawable</span><input type="number" value={cfg.verificationDays} onChange={(e) => setData({ ...cfg, verificationDays: e.target.value })} /></label>
        <label className="fld"><span className="lbl">Commission calculated on</span><select value={cfg.commissionBase} onChange={(e) => setData({ ...cfg, commissionBase: e.target.value })}><option value="order">Item value before coupon discount</option><option value="paid">Item value after coupon discount</option></select></label>
        <label className="fld"><span className="lbl">Minimum withdrawal (₹)</span><input type="number" value={cfg.minWithdrawal} onChange={(e) => setData({ ...cfg, minWithdrawal: e.target.value })} /></label>
        <div><button className="btn" onClick={save}>Save settings</button></div>
      </div>
      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Commission packages</h3>
        <table className="t"><thead><tr><th>Key</th><th>Name</th><th>Commission %</th><th>Price ₹</th><th>Tag</th><th /></tr></thead>
          <tbody>{pkgs.map((p, i) => (
            <tr key={i}>{(['key', 'name', 'pct', 'price', 'tag'] as const).map((k) => <td key={k}><input value={p[k] ?? ''} type={k === 'pct' || k === 'price' ? 'number' : 'text'} onChange={(e) => setPkgs(pkgs.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))} /></td>)}
              <td><button className="btn small ghost" onClick={() => setPkgs(pkgs.filter((_, n) => n !== i))}>✕</button></td></tr>
          ))}</tbody></table>
        <div className="row" style={{ marginTop: 8 }}><button className="btn small outline" onClick={() => setPkgs([...pkgs, { key: '', name: '', pct: 5, price: 0, tag: '' }])}>+ Add package</button><button className="btn small" onClick={savePk}>Save packages</button></div>
      </div>
    </div>
  );
}
