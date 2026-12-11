'use client';
import type { Portal } from './config';

export class ClientApiError extends Error { constructor(public status: number, message: string, public body?: unknown) { super(message); } }

/** Browser → same-origin proxy (/api/*). Session cookies are attached by the proxy. */
export async function call<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; portal?: Portal; query?: Record<string, unknown> } = {}): Promise<T> {
  const qs = opts.query ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString() : '';
  const res = await fetch(`/api/${path.replace(/^\//, '')}${qs}`, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: { ...(opts.form ? {} : { 'content-type': 'application/json' }), ...(opts.portal ? { 'x-portal': opts.portal } : {}) },
    body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    credentials: 'same-origin',
  });
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && (Array.isArray((data as any).message) ? (data as any).message.join(' ') : (data as any).message)) || `Request failed (${res.status})`;
    throw new ClientApiError(res.status, String(msg), data);
  }
  return data as T;
}

export const inr = (n: number | string | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: Number(n ?? 0) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function errMsg(e: unknown) { return e instanceof Error ? e.message : 'Something went wrong. Please try again.'; }
