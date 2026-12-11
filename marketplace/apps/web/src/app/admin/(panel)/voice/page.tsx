'use client';
import { useEffect, useState } from 'react';
import { call, errMsg } from '@/lib/client';
import { useLoad, PageHead, cell, DataTable } from '@/components/admin/kit';

export default function Voice() {
  const { data, reload } = useLoad<any>('admin/voice-announcements');
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  if (!data || !s) return <div className="skeleton" style={{ height: 200 }} />;
  const save = async () => {
    try { await call('admin/voice-announcements/settings', { method: 'PUT', body: { enabled: s.enabled, language: s.language, engine: s.engine, gender: s.gender, volume: s.volume, rate: s.rate, quiet_start: s.quietStart, quiet_end: s.quietEnd, desktop_notify: s.desktopNotify } }); setMsg({ ok: true, text: 'Saved.' }); reload(); }
    catch (e) { setMsg({ ok: false, text: errMsg(e) }); }
  };
  return (
    <>
      <PageHead title="Voice announcements"><button className="btn small outline" onClick={async () => { await call('admin/voice-announcements/test', { method: 'POST' }); setMsg({ ok: true, text: 'Test announcement queued — it plays in any admin tab with voice enabled.' }); reload(); }}>Send test</button></PageHead>
      {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
      {data.quietHours && <div className="alert info">Quiet hours are active now — announcements are held.</div>}
      <div className="card grid grid-2" style={{ padding: 16, marginBottom: 16 }}>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> Announcements enabled</label>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={s.desktopNotify} onChange={(e) => setS({ ...s, desktopNotify: e.target.checked })} /> Also show desktop notifications</label>
        <label className="fld"><span className="lbl">Language</span><select value={s.language} onChange={(e) => setS({ ...s, language: e.target.value })}>{[['en', 'English'], ['hi', 'Hindi'], ['te', 'Telugu'], ['ta', 'Tamil'], ['ml', 'Malayalam'], ['kn', 'Kannada']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="fld"><span className="lbl">Voice engine</span><select value={s.engine} onChange={(e) => setS({ ...s, engine: e.target.value })}><option value="browser">Browser (free)</option><option value="openai">OpenAI natural voice</option></select></label>
        <label className="fld"><span className="lbl">Voice</span><select value={s.gender} onChange={(e) => setS({ ...s, gender: e.target.value })}><option value="female">Female</option><option value="male">Male</option></select></label>
        <div><label>Volume ({s.volume})</label><input type="range" min={0.1} max={1} step={0.1} value={s.volume} onChange={(e) => setS({ ...s, volume: Number(e.target.value) })} /></div>
        <div><label>Speed ({s.rate})</label><input type="range" min={0.5} max={2} step={0.1} value={s.rate} onChange={(e) => setS({ ...s, rate: Number(e.target.value) })} /></div>
        <div className="row"><label className="fld"><span className="lbl">Quiet from</span><input type="time" value={s.quietStart} onChange={(e) => setS({ ...s, quietStart: e.target.value })} /></label><label className="fld"><span className="lbl">to</span><input type="time" value={s.quietEnd} onChange={(e) => setS({ ...s, quietEnd: e.target.value })} /></label></div>
        <div><button className="btn" onClick={save}>Save settings</button></div>
      </div>
      <h3>Recent announcements</h3>
      <DataTable endpoint="admin/voice-announcements" columns={[{ key: 'messageText', label: 'Message' }, { key: 'category', label: 'Category' }, { key: 'status', label: 'Status', render: cell.badge('status') }, { key: 'createdAt', label: 'Time', render: cell.date('createdAt') }]} />
    </>
  );
}
