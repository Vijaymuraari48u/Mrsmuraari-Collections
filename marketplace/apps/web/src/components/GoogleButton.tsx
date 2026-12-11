'use client';
import { useEffect, useRef } from 'react';

declare global { interface Window { google?: { accounts: { id: { initialize(o: Record<string, unknown>): void; renderButton(el: HTMLElement, o: Record<string, unknown>): void } } } } }
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

/** Google Identity Services button; posts the ID token to the API (legacy /google-auth). */
export function GoogleButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!CLIENT_ID || !el.current) return;
    const render = () => {
      window.google?.accounts.id.initialize({ client_id: CLIENT_ID, callback: (r: { credential: string }) => onCredential(r.credential) });
      if (el.current) window.google?.accounts.id.renderButton(el.current, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
    };
    if (window.google) return render();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = render; document.body.appendChild(s);
  }, [onCredential]);
  if (!CLIENT_ID) return null;
  return <div ref={el} style={{ display: 'flex', justifyContent: 'center' }} />;
}
