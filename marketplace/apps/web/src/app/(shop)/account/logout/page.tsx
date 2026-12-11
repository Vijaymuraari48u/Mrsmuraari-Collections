'use client';
import { useEffect } from 'react';

export default function Logout() {
  useEffect(() => { fetch('/api/session/logout?portal=customer', { method: 'POST' }).finally(() => { window.location.href = '/'; }); }, []);
  return <p>Signing you out…</p>;
}
