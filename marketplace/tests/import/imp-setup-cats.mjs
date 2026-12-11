import { adminLogin, sql } from './imp-lib.mjs';
const a = await adminLogin();
const have = new Set(sql('SELECT slug FROM categories').split('\n'));
const mk = async (name, parentId = null) => { const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-'); if (have.has(slug)) return Number(sql(`SELECT id FROM categories WHERE slug='${slug}'`)); const r = await a('/api/admin/catalog/categories', { method: 'POST', body: { name, parentId } }); return r.j.id; };
const sarees = await mk('Sarees'); await mk('Silk Sarees', sarees); await mk('Cotton Sarees', sarees); await mk('Chanderi Sarees', sarees);
await mk('Kurtis'); await mk('Lehengas'); await mk('Dupattas');
console.log(sql('SELECT id, parent_id, name, slug FROM categories ORDER BY id'));
