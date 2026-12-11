'use client';
import { useEffect, useRef, useState } from 'react';
import { call, errMsg, inr } from '@/lib/client';

interface Msg { role: 'me' | 'ai'; text: string; products?: Array<{ id: number; name: string; url?: string; slug: string; image?: string | null; price?: number; priceFrom?: number }> }
interface Lang { code?: string; name: string; native?: string; speech?: string }

function sessionId(): string {
  const k = 'mm_ai_session';
  let v = localStorage.getItem(k);
  if (!v || !/^[A-Za-z0-9_-]{8,128}$/.test(v)) {
    v = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(k, v);
  }
  return v;
}

/** Floating shopping assistant: text, voice input, spoken replies and image search (legacy AI widget). */
export function Assistant() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [langs, setLangs] = useState<Record<string, Lang>>({});
  const [lang, setLang] = useState('auto');
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'ai', text: 'Namaste! I can help you find products, track orders, and answer questions about sizes, delivery and returns.' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [speak, setSpeak] = useState(false);
  const [recording, setRecording] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { call<{ enabled: boolean; languages: Record<string, Lang> }>('ai/languages').then((r) => { setEnabled(r.enabled); setLangs(r.languages ?? {}); }).catch(() => setEnabled(false)); }, []);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs, busy]);

  const say = async (reply: string, language: string) => {
    if (!speak || !reply) return;
    try {
      const res = await fetch('/api/ai/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: reply, language }) });
      if (!res.ok) return;
      const url = URL.createObjectURL(await res.blob());
      const a = new Audio(url); a.onended = () => URL.revokeObjectURL(url); await a.play();
    } catch { /* audio is optional */ }
  };
  const handle = (r: { reply: string; language: string; products?: Msg['products']; transcript?: string }) => {
    setMsgs((m) => [...m, { role: 'ai', text: r.reply, products: r.products }]);
    if (r.reply && /cart|bag/i.test(r.reply)) window.dispatchEvent(new Event('cart:changed'));
    void say(r.reply, r.language);
  };

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText(''); setMsgs((m) => [...m, { role: 'me', text: message }]); setBusy(true);
    try { handle(await call('ai/chat', { body: { sessionId: sessionId(), message, language: lang === 'auto' ? undefined : lang } })); }
    catch (err) { setMsgs((m) => [...m, { role: 'ai', text: errMsg(err) }]); }
    finally { setBusy(false); }
  };

  const toggleMic = async () => {
    if (recording) { rec.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream); const chunks: Blob[] = [];
      mr.ondataavailable = (ev) => chunks.push(ev.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop()); setRecording(false);
        const fd = new FormData(); fd.append('audio', new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), 'voice.webm'); fd.append('sessionId', sessionId());
        if (lang !== 'auto') fd.append('language', lang);
        setBusy(true);
        try {
          const r = await call<{ reply: string; language: string; products?: Msg['products']; transcript?: string }>('ai/voice', { form: fd });
          if (r.transcript) setMsgs((m) => [...m, { role: 'me', text: `🎤 ${r.transcript}` }]);
          handle(r);
        } catch (err) { setMsgs((m) => [...m, { role: 'ai', text: errMsg(err) }]); } finally { setBusy(false); }
      };
      rec.current = mr; mr.start(); setRecording(true);
      setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, 30_000);
    } catch { setMsgs((m) => [...m, { role: 'ai', text: 'Microphone access was blocked. Please allow it in your browser to use voice.' }]); }
  };

  const imageSearch = async (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData(); fd.append('image', f);
    setMsgs((m) => [...m, { role: 'me', text: `📷 ${f.name}` }]); setBusy(true);
    try {
      const r = await call<{ products?: Msg['products'] }>('ai/image-search', { form: fd });
      const products = r.products ?? [];
      setMsgs((m) => [...m, { role: 'ai', text: products.length ? 'Here are similar products:' : 'I could not find similar products. Try another photo.', products }]);
    } catch (err) { setMsgs((m) => [...m, { role: 'ai', text: errMsg(err) }]); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  if (!enabled) return null;
  return (
    <>
      <button className="btn assistant-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? '✕ Close' : '💬 Ask MrsMuraari'}</button>
      {open && (
        <div className="assistant" role="dialog" aria-label="Shopping assistant">
          <div className="row between" style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}>
            <strong>Shopping assistant</strong>
            <div className="row" style={{ gap: 6 }}>
              <select value={lang} onChange={(e) => setLang(e.target.value)} style={{ width: 'auto', padding: '4px 6px' }} aria-label="Language">
                <option value="auto">Auto</option>
                {Object.entries(langs).map(([code, l]) => <option key={code} value={code}>{l.native ?? l.name}</option>)}
              </select>
              <button className="btn small ghost" onClick={() => setSpeak((s) => !s)} title="Speak replies" aria-pressed={speak}>{speak ? '🔊' : '🔈'}</button>
            </div>
          </div>
          <div className="msgs" ref={box}>
            {msgs.map((m, i) => (
              <div key={i} className={`bubble ${m.role}`}>
                {m.text}
                {m.products && m.products.length > 0 && (
                  <div className="stack" style={{ marginTop: 8, gap: 6 }}>
                    {m.products.slice(0, 6).map((p) => (
                      <a key={p.id} href={p.url ?? `/product/${p.slug}`} className="row" style={{ gap: 8, color: 'inherit' }}>
                        {p.image && <img src={p.image} alt="" width={44} height={56} style={{ objectFit: 'cover', borderRadius: 6 }} />}
                        <span className="small">{p.name}<br /><strong>{inr(p.price ?? p.priceFrom ?? 0)}</strong></span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="bubble ai muted">Typing…</div>}
          </div>
          <form onSubmit={send} className="row" style={{ padding: 8, gap: 6, borderTop: '1px solid var(--line)' }}>
            <button type="button" className="btn small ghost" onClick={() => file.current?.click()} title="Search by photo" disabled={busy}>📷</button>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => imageSearch(e.target.files?.[0])} />
            <button type="button" className={`btn small ${recording ? '' : 'ghost'}`} onClick={toggleMic} title="Speak" disabled={busy && !recording}>{recording ? '⏹' : '🎤'}</button>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything…" maxLength={1000} style={{ flex: 1 }} />
            <button className="btn small" disabled={busy || !text.trim()}>Send</button>
          </form>
        </div>
      )}
    </>
  );
}
