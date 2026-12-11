'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { DataTable, PageHead, FormModal, cell, useLoad, Kpi } from '@/components/admin/kit';
import { inr, label } from '@/lib/format';

type Tab = 'posts' | 'create' | 'platforms' | 'insights';
const CRED_FIELDS: Record<string, string[]> = {
  facebook: ['accessToken', 'pageId'], instagram: ['accessToken', 'igAccountId'], pinterest: ['accessToken', 'boardId'], telegram: ['botToken', 'chatId'],
};

export default function Marketing() {
  const [tab, setTab] = useState<Tab>('posts');
  const [k, setK] = useState(0);
  const [editPost, setEditPost] = useState<any>(null);
  return (
    <>
      <PageHead title="Marketing" />
      <nav className="tabs">{([['posts', 'Posts'], ['create', 'Create from products'], ['platforms', 'Platforms'], ['insights', 'Insights']] as Array<[Tab, string]>).map(([key, l]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{l}</button>)}</nav>
      {tab === 'posts' && (
        <DataTable endpoint="admin/marketing/posts" reloadKey={k}
          filters={[{ key: 'status', label: 'Status', type: 'select', options: ['draft', 'approved', 'published', 'manual', 'failed'] }, { key: 'platform', label: 'Platform' }]}
          actions={[
            { label: 'Edit', onClick: (r) => setEditPost(r) },
            { label: 'Approve', show: (r) => r.status === 'draft', onClick: async (r, reload) => { await call(`admin/marketing/posts/${r.id}/approve`, { method: 'POST' }); reload(); } },
            { label: 'Publish', tone: 'primary', show: (r) => ['approved', 'failed'].includes(r.status), onClick: async (r, reload) => {
              const res = await call<any>(`admin/marketing/posts/${r.id}/publish`, { method: 'POST' });
              if (res.manual) { await navigator.clipboard?.writeText(`${r.caption}\n\n${r.hashtags ?? ''}\n${r.targetUrl ?? ''}`).catch(() => {}); alert('This platform has no posting API connected. The caption was copied — post it manually.'); }
              reload();
            } },
            { label: 'Delete', tone: 'danger', onClick: async (r, reload) => { if (confirm('Delete this post?')) { await call(`admin/marketing/posts/${r.id}`, { method: 'DELETE' }); reload(); } } },
          ]}
          columns={[
            { key: 'platform', label: 'Platform', render: (r) => label(r.platform) }, { key: 'imageUrl', label: '', render: cell.img('imageUrl') },
            { key: 'caption', label: 'Caption', render: (r) => <div className="small" style={{ maxWidth: 440, whiteSpace: 'pre-wrap' }}>{String(r.caption ?? '').slice(0, 260)}<div className="muted">{r.hashtags}</div></div> },
            { key: 'status', label: 'Status', render: (r) => <>{cell.badge('status')(r)}{r.errorMessage && <div className="small" style={{ color: 'var(--bad)' }}>{r.errorMessage}</div>}{r.externalPostUrl && <a className="small" href={r.externalPostUrl} target="_blank" rel="noopener noreferrer"> View</a>}</> },
            { key: 'createdAt', label: 'Created', render: cell.date('createdAt') },
          ]} />
      )}
      {tab === 'create' && <Create onDone={() => { setK(k + 1); setTab('posts'); }} />}
      {tab === 'platforms' && <Platforms />}
      {tab === 'insights' && <Insights />}
      {editPost && <FormModal title="Edit post" initial={editPost} onClose={() => setEditPost(null)}
        fields={[{ key: 'caption', label: 'Caption', type: 'textarea', required: true }, { key: 'hashtags', label: 'Hashtags', full: true }, { key: 'imageUrl', label: 'Image URL', full: true }, { key: 'targetUrl', label: 'Link', full: true }, { key: 'scheduledAt', label: 'Schedule for', type: 'datetime' }]}
        onSubmit={async (v) => { await call(`admin/marketing/posts/${editPost.id}`, { method: 'PUT', body: v }); setK(k + 1); }} />}
    </>
  );
}

function Create({ onDone }: { onDone: () => void }) {
  const { data } = useLoad<any[]>('admin/marketing/unmarketed', { query: { limit: 30 } });
  const [platforms, setPlatforms] = useState<string[]>(['facebook', 'instagram', 'pinterest', 'telegram']);
  const [tone, setTone] = useState('warm and elegant');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const gen = async (id: number) => { setBusy(id); setMsg(null); try { await call(`admin/marketing/generate/${id}`, { body: { platforms, tone } }); onDone(); } catch (e) { setMsg(errMsg(e)); } finally { setBusy(null); } };
  return (
    <div className="stack">
      <div className="card row" style={{ padding: 12, flexWrap: 'wrap' }}>
        <strong>Platforms:</strong>
        {['facebook', 'instagram', 'pinterest', 'telegram', 'twitter', 'linkedin', 'threads', 'whatsapp'].map((p) => <label key={p} className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={platforms.includes(p)} onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))} />{label(p)}</label>)}
        <input value={tone} onChange={(e) => setTone(e.target.value)} style={{ maxWidth: 220 }} placeholder="Tone" />
      </div>
      {msg && <div className="alert error">{msg}</div>}
      <p className="small muted">Products that have never been promoted. AI writes a draft caption for each selected platform; nothing is posted until you approve and publish.</p>
      <div className="grid grid-products">
        {(data ?? []).map((p) => (
          <div key={p.id} className="pcard"><div className="img">{p.image && <img src={p.image} alt="" />}</div>
            <div className="body"><div className="name">{p.name}</div><div className="small">{inr(p.priceFrom)}</div><button className="btn small" disabled={busy === p.id} onClick={() => gen(p.id)}>{busy === p.id ? 'Writing…' : 'Generate posts'}</button></div></div>
        ))}
      </div>
    </div>
  );
}

function Platforms() {
  const { data, reload } = useLoad<any[]>('admin/marketing/platforms');
  const [edit, setEdit] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      <table className="t card"><thead><tr><th>Platform</th><th>Posting</th><th>Status</th><th>Account</th><th>Active</th><th /></tr></thead>
        <tbody>{(data ?? []).map((p) => (
          <tr key={p.key}><td>{p.name}</td><td>{p.live ? 'Automatic' : 'Webhook or manual'}</td><td><span className={`badge ${p.connectionStatus === 'connected' ? 'ok' : ''}`}>{p.connectionStatus}</span>{p.lastError && <div className="small" style={{ color: 'var(--bad)' }}>{p.lastError}</div>}</td>
            <td>{p.accountName ?? '—'}</td><td>{p.isActive ? 'Yes' : 'No'}</td>
            <td style={{ whiteSpace: 'nowrap' }}><button className="btn small ghost" onClick={() => setEdit(p)}>Configure</button>
              {p.connectionStatus === 'connected' && <button className="btn small ghost" onClick={async () => { try { const r = await call<any>(`admin/marketing/platforms/${p.key}/test`, { method: 'POST' }); setMsg({ ok: !!r.ok, text: r.message ?? JSON.stringify(r) }); } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } reload(); }}>Test</button>}
              {p.connectionStatus === 'connected' && <button className="btn small ghost" onClick={async () => { if (confirm('Disconnect and delete stored credentials?')) { await call(`admin/marketing/platforms/${p.key}/disconnect`, { method: 'POST' }); reload(); } }}>Disconnect</button>}</td></tr>
        ))}</tbody></table>
      {edit && <FormModal title={`Configure ${edit.name}`} initial={{ isActive: edit.isActive, accountName: edit.accountName, accountId: edit.accountId }} onClose={() => setEdit(null)}
        fields={[{ key: 'isActive', label: 'Active', type: 'checkbox' }, { key: 'accountName', label: 'Account / page name' }, { key: 'accountId', label: 'Account ID' },
          ...(CRED_FIELDS[edit.key] ?? []).map((f) => ({ key: f, label: `${label(f)}${edit.configured?.[f] ? ' (saved — leave blank to keep)' : ''}`, type: 'password' as const })),
          { key: 'webhookUrl', label: `Webhook URL (Zapier/Make/n8n)${edit.configured?.webhookUrl ? ' — saved' : ''}`, full: true }, { key: 'webhookSecret', label: 'Webhook signing secret', type: 'password' }]}
        onSubmit={async (v) => { const body = Object.fromEntries(Object.entries(v).filter(([key, val]) => typeof val === 'boolean' || ['accountName', 'accountId'].includes(key) || (val !== '' && val !== null))); await call(`admin/marketing/platforms/${edit.key}`, { method: 'PUT', body }); reload(); }} />}
      <p className="small muted" style={{ marginTop: 8 }}>Tokens are stored encrypted. Platforms without a connected API produce “manual” posts: the caption is copied for you to post by hand.</p>
    </>
  );
}

function Insights() {
  const { data } = useLoad<Array<{ platform: string; status: string; count: number }>>('admin/marketing/insights');
  const by = new Map<string, Record<string, number>>();
  for (const r of data ?? []) by.set(r.platform, { ...(by.get(r.platform) ?? {}), [r.status]: r.count });
  return <div className="kpis">{[...by.entries()].map(([p, s]) => <Kpi key={p} label={label(p)} value={s.published ?? 0} hint={Object.entries(s).map(([k, v]) => `${v} ${k}`).join(' · ')} />)}{!by.size && <p className="muted">No posts yet.</p>}</div>;
}
