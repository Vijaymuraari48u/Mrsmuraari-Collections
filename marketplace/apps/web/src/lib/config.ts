export const API_URL = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

export type Portal = 'customer' | 'admin' | 'vendor' | 'affiliate';
export const COOKIE: Record<Portal, string> = { customer: 'mm_customer', admin: 'mm_admin', vendor: 'mm_vendor', affiliate: 'mm_affiliate' };
export const CART_COOKIE = 'mm_cart';

/** Which session a proxied API path uses. */
export function portalFor(path: string, hint?: string | null): Portal {
  if (hint === 'admin' || hint === 'vendor' || hint === 'affiliate' || hint === 'customer') return hint;
  if (path.startsWith('admin/') || path.startsWith('seo/admin')) return 'admin';
  if (path.startsWith('vendor/')) return 'vendor';
  if (path.startsWith('affiliate/')) return 'affiliate';
  return 'customer';
}

/** Login endpoints whose { token } response is turned into an httpOnly cookie. */
export const LOGIN_PATHS: Record<string, Portal> = {
  'auth/login': 'customer', 'auth/register': 'customer', 'auth/google': 'customer',
  'admin/auth/login': 'admin', 'vendor/auth/login': 'vendor', 'vendor/register': 'vendor',
  'affiliate/auth/login': 'affiliate', 'affiliate/auth/otp/verify': 'affiliate', 'affiliate/apply': 'affiliate',
};
export const SESSION_DAYS: Record<Portal, number> = { customer: 30, admin: 0.5, vendor: 7, affiliate: 7 };
