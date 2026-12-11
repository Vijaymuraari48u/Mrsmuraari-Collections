import { adminLogin, browser, check, done, sql } from './imp-lib.mjs';
const slug = sql("SELECT slug FROM products WHERE status='ACTIVE' AND category_id IS NOT NULL ORDER BY id DESC LIMIT 1");
const cat = sql("SELECT slug FROM categories WHERE parent_id IS NULL AND slug<>'smoke-sarees' LIMIT 1");
const guest = browser();
for (const p of ['/', '/shop', '/categories', `/shop/category/${cat}`, `/product/${slug}`, '/cart', '/checkout', '/login', '/register', '/forgot-password', '/track', '/blog', '/faq', '/contact', '/wishlist', '/shipping-policy', '/vendor/login', '/vendor/register', '/affiliate/login', '/affiliate/apply', '/admin/login', '/sitemap.xml']) {
  const r = await guest(p); check(r.status === 200, `shop ${p}`, r.status);
}
const s = await guest(`/shop?q=silk`); check(s.status === 200 && s.t.includes('Silk'), 'search "silk" shows products');
const a = await adminLogin();
const admin = ['dashboard', 'orders', 'products', 'categories', 'brands', 'coupons', 'customers', 'reviews', 'vendors', 'settlements', 'affiliates', 'suppliers', 'shipping', 'import', 'content', 'seo', 'marketing', 'ai', 'reports', 'voice', 'audit', 'settings', 'staff', 'profile'];
for (const p of admin) { const r = await a(`/admin/${p}`); check(r.status === 200, `admin /admin/${p}`, r.status); }
const pid = sql(`SELECT id FROM products WHERE slug='${slug}'`);
check((await a(`/admin/products/${pid}`)).status === 200, 'admin product editor (imported product)');
done();
