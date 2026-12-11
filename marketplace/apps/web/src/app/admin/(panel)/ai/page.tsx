'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { useLoad, PageHead, Kpi, DataTable, cell } from '@/components/admin/kit';
import { inr } from '@/lib/format';

export default function Ai() {
  const { data: u } = useLoad<any>('admin/ai/usage', { query: { days: 30 } });
  const [conv, setConv] = useState<any>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const open = async (c: any) => { setConv(c); setMsgs(await call<any[]>('admin/ai/conversations/messages', { query: { id: c.id } })); };
  const sum = (k: string) => (u?.days ?? []).reduce((s: number, d: any) => s + Number(d[k] ?? 0), 0);
  return (
    <>
      <PageHead title="AI shopping assistant" />
      {u && (
        <div className="kpis">
          <Kpi label="Status" value={u.configured ? 'Enabled' : 'Not configured'} hint={u.configured ? undefined : 'Set OPENAI_API_KEY on the server'} />
          <Kpi label="Spend this month" value={inr(u.monthSpendInr)} hint={`${u.budgetUsedPct}% of ${inr(u.monthlyBudgetInr)} budget`} />
          <Kpi label="Requests (30 days)" value={sum('totalRequests').toLocaleString('en-IN')} />
          <Kpi label="Voice / TTS / image search" value={`${sum('voiceRequests')} / ${sum('ttsRequests')} / ${sum('imageSearches')}`} />
        </div>
      )}
      <h3>Conversations</h3>
      <DataTable endpoint="admin/ai/conversations" actions={[{ label: 'View', onClick: (r) => open(r) }]} columns={[
        { key: 'id', label: '#' }, { key: 'channel', label: 'Channel' }, { key: 'language', label: 'Language' }, { key: 'userId', label: 'Customer', render: (r) => (r.userId ? `#${r.userId}` : 'Guest') },
        { key: 'messages', label: 'Messages', render: (r) => r._count?.messages ?? 0 }, { key: 'updatedAt', label: 'Last message', render: cell.date('updatedAt') },
      ]} />
      {conv && (
        <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && setConv(null)}>
          <div className="modal stack">
            <div className="row between"><h3 style={{ margin: 0 }}>Conversation #{conv.id}</h3><button className="btn small ghost" onClick={() => setConv(null)}>✕</button></div>
            {msgs.map((m) => <div key={m.id} className={`bubble ${m.role === 'user' ? 'me' : 'ai'}`} style={{ maxWidth: '100%' }}>{m.content}<div className="small" style={{ opacity: 0.6 }}>{m.intent ?? ''} {m.costInr ? `· ₹${Number(m.costInr).toFixed(3)}` : ''}</div></div>)}
          </div>
        </div>
      )}
    </>
  );
}
