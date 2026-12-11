import { cookies, headers } from 'next/headers';
import { API_URL, CART_COOKIE, COOKIE, Portal } from './config';

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

/**
 * Server-side call to the NestJS API from Server Components. Forwards the
 * visitor's host (multi-store resolution) and the session cookie for the
 * given portal. Results are not cached unless `revalidate` is set.
 */
export async function api<T = any>(path: string, opts: { portal?: Portal; method?: string; body?: unknown; revalidate?: number; query?: Record<string, unknown> } = {}): Promise<T> {
  const h = await headers();
  const c = await cookies();
  const qs = opts.query ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString() : '';
  const token = opts.portal ? c.get(COOKIE[opts.portal])?.value : undefined;
  const cart = c.get(CART_COOKIE)?.value;
  const res = await fetch(`${API_URL}/api/${path.replace(/^\//, '')}${qs}`, {
    method: opts.method ?? 'GET',
    headers: {
      'content-type': 'application/json', accept: 'application/json',
      'x-store-host': (h.get('x-forwarded-host') ?? h.get('host') ?? '').split(':')[0],
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cart ? { 'x-cart-token': cart } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    ...(opts.revalidate !== undefined && !token ? { next: { revalidate: opts.revalidate } } : { cache: 'no-store' as const }),
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(res.status, (data && (data.message || data.error)) || `API ${res.status}`, data);
  return data as T;
}

/** Same as api() but returns null on 404 (for pages that call notFound()). */
export async function apiOrNull<T = any>(path: string, opts: Parameters<typeof api>[1] = {}): Promise<T | null> {
  try { return await api<T>(path, opts); } catch (e) { if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null; throw e; }
}

export async function session(portal: Portal): Promise<boolean> {
  return !!(await cookies()).get(COOKIE[portal])?.value;
}
