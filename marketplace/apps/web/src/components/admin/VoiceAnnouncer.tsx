'use client';
import { useEffect, useRef, useState } from 'react';
import { call } from '@/lib/client';

interface Ann { id: string; messageText: string; category: string; priority: number }
interface Cfg { enabled: boolean; language: string; engine: string; volume: number; rate: number; desktopNotify: boolean }
const SPEECH: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', ml: 'ml-IN', kn: 'kn-IN' };

/**
 * Legacy "voice centre": speaks new-order / payment / return events to admins.
 * Polls the queue (works across API and worker processes) and plays each
 * announcement once. Browsers block audio until the admin clicks once, so a
 * small toggle is shown until sound is enabled.
 */
export function VoiceAnnouncer() {
  const [on, setOn] = useState(false);
  const cfg = useRef<Cfg | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    setOn(localStorage.getItem('mm_voice_on') === '1');
    call<{ settings: Cfg }>('admin/voice-announcements').then((r) => { cfg.current = r.settings; }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!on) return;
    // Never rejects and always finishes, so one failed announcement cannot stop the queue.
    const speak = async (a: Ann): Promise<void> => {
      const c = cfg.current;
      if (c?.desktopNotify && 'Notification' in window && Notification.permission === 'granted') {
        // Android Chrome has no Notification constructor (it throws); the spoken announcement still plays.
        try { new Notification('MrsMuraari', { body: a.messageText }); } catch { /* no desktop notifications here */ }
      }
      if (c?.engine === 'openai') {
        try {
          const res = await fetch('/api/admin/voice-announcements/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: a.messageText }) });
          if (res.ok) {
            const url = URL.createObjectURL(await res.blob()); const audio = new Audio(url); audio.volume = Math.min(1, c.volume ?? 1);
            const done = new Promise<void>((resolve) => { audio.onended = audio.onerror = () => { URL.revokeObjectURL(url); resolve(); }; });
            await audio.play(); await done; return;
          }
        } catch { /* fall back to browser speech */ }
      }
      if (!('speechSynthesis' in window)) return;
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(a.messageText);
        u.lang = SPEECH[c?.language ?? 'en'] ?? 'en-IN'; u.volume = Math.min(1, c?.volume ?? 1); u.rate = c?.rate ?? 1;
        u.onend = u.onerror = () => resolve();
        try { window.speechSynthesis.speak(u); } catch { resolve(); }
      });
    };
    const tick = async () => {
      if (busy.current || cfg.current?.enabled === false || document.hidden) return;
      busy.current = true;
      try {
        const r = await call<{ items: Ann[] }>('admin/voice-announcements/poll');
        for (const a of r.items) {
          // Claim first; only the tab that wins the claim speaks it, so two open admin tabs never repeat an announcement.
          const c = await call<{ claimed?: boolean }>(`admin/voice-announcements/mark-played/${a.id}`, { method: 'POST' });
          if (c.claimed !== false) await speak(a);
        }
      } catch { /* offline or no permission */ } finally { busy.current = false; }
    };
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [on]);

  const toggle = () => {
    const next = !on; setOn(next); localStorage.setItem('mm_voice_on', next ? '1' : '0');
    if (next && 'Notification' in window && Notification.permission === 'default' && cfg.current?.desktopNotify) Notification.requestPermission();
    if (next && 'speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance('Voice announcements on'));
  };
  return (
    <button onClick={toggle} className={`btn small ${on ? '' : 'outline'}`} style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 50 }} title="Voice announcements">
      {on ? '🔊 Voice on' : '🔈 Enable voice alerts'}
    </button>
  );
}
