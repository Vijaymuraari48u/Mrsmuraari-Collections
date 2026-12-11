'use client';
import { useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead } from '@/components/admin/kit';
import { dateTime, label, statusTone } from '@/lib/format';

export default function VendorSupport() {
  const { data: tickets, reload } = useLoad<any[]>('vendor/support');
  const [open, setOpen] = useState<number | null>(null);
  const [nt, setNt] = useState({ subject: '', message: '' });
  const [reply, setReply] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const create = async (e: React.FormEvent) => { e.preventDefault(); setErr(null); try { const t = await call<any>('vendor/support', { body: nt }); setNt({ subject: '', message: '' }); setOpen(t.id); reload(); } catch (x) { setErr(errMsg(x)); } };
  const send = async (id: number) => { if (!reply.trim()) return; try { await call(`vendor/support/${id}/reply`, { body: { message: reply } }); setReply(''); reload(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <>
      <PageHead title="Support" />
      {err && <div className="alert error">{err}</div>}
      <div className="two-col">
        <div className="stack">
          {(tickets ?? []).map((t) => (
            <div key={t.id} className="card" style={{ padding: 14 }}>
              <div className="row between" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === t.id ? null : t.id)}>
                <strong>{t.subject}</strong><span><span className={`badge ${statusTone(t.status)}`}>{label(t.status)}</span> <span className="small muted">{dateTime(t.updatedAt)}</span></span>
              </div>
              {open === t.id && (
                <div className="stack" style={{ marginTop: 10 }}>
                  {(t.messages ?? []).map((m: any, i: number) => <div key={i} className={`bubble ${m.from === 'vendor' ? 'me' : 'ai'}`}>{m.text}<div className="small" style={{ opacity: 0.6 }}>{m.from === 'vendor' ? 'You' : 'MrsMuraari'} · {dateTime(m.at)}</div></div>)}
                  <div className="row"><input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply" /><button className="btn small" onClick={() => send(t.id)}>Send</button></div>
                </div>
              )}
            </div>
          ))}
          {tickets && !tickets.length && <p className="muted">No tickets yet.</p>}
        </div>
        <form className="card stack" style={{ padding: 16 }} onSubmit={create}>
          <h3 style={{ margin: 0 }}>New request</h3>
          <label className="fld"><span className="lbl">Subject</span><input required maxLength={200} value={nt.subject} onChange={(e) => setNt({ ...nt, subject: e.target.value })} /></label>
          <label className="fld"><span className="lbl">Message</span><textarea required rows={6} value={nt.message} onChange={(e) => setNt({ ...nt, message: e.target.value })} /></label>
          <button className="btn">Send to MrsMuraari</button>
        </form>
      </div>
    </>
  );
}
