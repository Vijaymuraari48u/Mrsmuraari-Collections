import { NextRequest, NextResponse } from 'next/server';
import { API_URL, CART_COOKIE, COOKIE, LOGIN_PATHS, Portal, SESSION_DAYS, portalFor } from '@/lib/config';

/**
 * Backend-for-frontend proxy: the browser only talks to this origin. Session
 * tokens live in httpOnly cookies and are attached here, so client-side
 * scripts can never read them. State-changing requests must come from our
 * own origin (CSRF protection for cookie-based auth).
 */
export const dynamic = 'force-dynamic';

const HOP = new Set(['host', 'connection', 'content-length', 'cookie', 'authorization', 'x-cart-token', 'x-portal', 'origin', 'referer']);

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return req.headers.get('sec-fetch-site') !== 'cross-site';
  try { return new URL(origin).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host')); } catch { return false; }
}

const cookieOpts = (days: number) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: Math.round(days * 86400) });

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path;
  const path = parts.join('/');
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return NextResponse.json({ message: 'Cross-site request blocked.' }, { status: 403 });

  // Local session endpoints
  if (path === 'session/logout') {
    const portal = (req.nextUrl.searchParams.get('portal') ?? 'customer') as Portal;
    const res = NextResponse.json({ ok: true });
    if (COOKIE[portal]) res.cookies.set(COOKIE[portal], '', { ...cookieOpts(0), maxAge: 0 });
    return res;
  }
  if (path === 'session/socket-token') {
    // Short-lived handover for the Socket.IO handshake (portal pages only).
    const portal = (req.nextUrl.searchParams.get('portal') ?? '') as Portal;
    if (!['admin', 'vendor', 'affiliate'].includes(portal)) return NextResponse.json({ token: null });
    return NextResponse.json({ token: req.cookies.get(COOKIE[portal])?.value ?? null });
  }

  const portal = portalFor(path, req.headers.get('x-portal'));
  const token = req.cookies.get(COOKIE[portal])?.value;
  const cart = req.cookies.get(CART_COOKIE)?.value;
  const headers = new Headers();
  req.headers.forEach((v, k) => { if (!HOP.has(k.toLowerCase())) headers.set(k, v); });
  headers.set('x-store-host', (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(':')[0]);
  headers.set('x-forwarded-for', req.headers.get('x-forwarded-for') ?? '');
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (cart) headers.set('x-cart-token', cart);

  const upstream = await fetch(`${API_URL}/api/${path}${req.nextUrl.search}`, {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(), redirect: 'manual', cache: 'no-store',
  });

  const type = upstream.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    const out = new NextResponse(upstream.body, { status: upstream.status });
    for (const h of ['content-type', 'content-disposition', 'cache-control']) { const v = upstream.headers.get(h); if (v) out.headers.set(h, v); }
    return out;
  }
  const data = await upstream.json().catch(() => null);
  const loginPortal = LOGIN_PATHS[path];
  const res = NextResponse.json(data && loginPortal && data.token ? { ...data, token: undefined } : data, { status: upstream.status });
  if (upstream.ok && loginPortal && data?.token) res.cookies.set(COOKIE[loginPortal], data.token, cookieOpts(SESSION_DAYS[loginPortal]));
  if (upstream.ok && path.startsWith('cart') && typeof data?.token === 'string') res.cookies.set(CART_COOKIE, data.token, cookieOpts(60));
  if (upstream.status === 401 && token) res.cookies.set(COOKIE[portal], '', { ...cookieOpts(0), maxAge: 0 });
  return res;
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE, handle as PATCH };
