// Product search, filters, sorting, suggestions, storefront search page and the search re-index.
// The re-index part runs the real script against the sandbox's OpenSearch stand-in (127.0.0.1:4010/opensearch).
import { execFileSync } from 'child_process';
import { ROOT, WEB } from '../_env.mjs';
import { adminHeaders, call, check, done, sandbox, stamp } from './_lib.mjs';

const A = await adminHeaders();
const word = `Zarivanna${stamp}`;
const mk = async (name, variants, offers, extra = {}) => {
  const r = await call('admin/catalog/products', { method: 'POST', headers: A, body: { name, categoryId: 1, status: 'ACTIVE', description: '<p>Search test</p>', tags: `searchtest`, variants, offers, ...extra } });
  if (!r.ok) throw new Error(`create failed ${JSON.stringify(r.j)}`);
  return r.j.id;
};
const silk = await mk(`${word} Kanjivaram Silk Saree`,
  [{ sku: `ZK-S-${stamp}`, size: 'S', color: 'Ruby' }, { sku: `ZK-M-${stamp}`, size: 'M', color: 'Emerald' }],
  [{ variantSku: `ZK-S-${stamp}`, mrp: 2999, price: 2499, stock: 5 }, { variantSku: `ZK-M-${stamp}`, mrp: 2999, price: 2599, stock: 3 }]);
const cotton = await mk(`${word} Cotton Kurta`, [{ sku: `ZC-L-${stamp}`, size: 'L', color: 'Ruby' }], [{ variantSku: `ZC-L-${stamp}`, mrp: 1199, price: 899, stock: 0 }]);

const s = async (qs) => (await call(`catalog/products?${qs}`)).j;
const names = (r) => (r.items ?? []).map((i) => i.id);
let r = await s(`q=${word}`);
check(r.total === 2 && r.engine === 'mysql', 'keyword search finds both new products', `${r.total} via ${r.engine}`);
check(names(await s(`q=${word}+kanjivaram`)).join() === String(silk), 'multi-word search narrows to the silk saree');
check((await s(`q=${word}+nothingmatches`)).total === 0, 'no false matches for an unknown word');
check(names(await s(`q=${word}&colors=Emerald`)).join() === String(silk), 'colour filter');
check(names(await s(`q=${word}&sizes=L`)).join() === String(cotton), 'size filter');
check(names(await s(`q=${word}&sizes=S,L`)).length === 2, 'several sizes at once (either matches)');
check(names(await s(`q=${word}&minPrice=1000`)).join() === String(silk), 'minimum price filter');
check(names(await s(`q=${word}&maxPrice=1000`)).join() === String(cotton), 'maximum price filter');
check(names(await s(`q=${word}&inStock=1`)).join() === String(silk), '"in stock only" hides the sold-out kurta');
check(names(await s(`q=${word}&sort=price_asc`)).join() === `${cotton},${silk}`, 'sort by price, low to high');
check(names(await s(`q=${word}&sort=price_desc`)).join() === `${silk},${cotton}`, 'sort by price, high to low');
r = await s(`q=${word}`);
const sizes = (r.facets?.sizes ?? []).map((f) => f.value).sort().join(), colors = (r.facets?.colors ?? []).map((f) => f.value).sort().join();
check(sizes === 'L,M,S' && colors === 'Emerald,Ruby', 'filter options (facets) list the sizes and colours in the results', `${sizes} | ${colors}`);
check(r.items.every((i) => i.url || i.slug), 'results carry product links');
const cat = (await call('admin/catalog/categories', { headers: A })).j.find?.((c) => c.id === 1);
if (cat) check(names(await s(`q=${word}&category=${cat.slug}`)).length === 2, 'category filter', cat.slug);
const sug = (await call(`catalog/suggest?q=${word}`)).j;
check(Array.isArray(sug) && sug.length === 2, 'search suggestions while typing', sug.length);
check((await call('catalog/suggest?q=a')).j.length === 0, 'no suggestions for a single letter');

const page = await fetch(`${WEB}/shop?q=${word}`).then(async (x) => ({ status: x.status, t: await x.text() }));
check(page.status === 200 && page.t.includes(`${word} Kanjivaram Silk Saree`), 'storefront search page shows the results', page.status);
const pageF = await fetch(`${WEB}/shop?q=${word}&colors=Emerald`).then((x) => x.text());
check(pageF.includes('Kanjivaram') && !pageF.includes(`${word} Cotton Kurta`), 'storefront applies filters from the address bar');

await call(`admin/catalog/products/${cotton}`, { method: 'PUT', headers: A, body: { name: `${word} Cotton Kurta`, status: 'INACTIVE' } });
check(names(await s(`q=${word}`)).join() === String(silk), 'deactivated product disappears from search');

// Re-index
const ri = await call('admin/catalog/reindex', { method: 'POST', headers: A });
check(ri.ok && ri.j.engine === 'mysql' && ri.j.indexed === 0, 'admin re-index on MySQL search reports there is nothing to rebuild', JSON.stringify(ri.j));
await sandbox('/opensearch/seed', { index: 'mmtest_products', id: cotton, doc: { name: 'stale', status: 'ACTIVE' } });
const out = execFileSync(process.execPath, ['dist/scripts/reindex-search.js'], { cwd: `${ROOT}/apps/api`, encoding: 'utf8',
  env: { ...process.env, OPENSEARCH_URL: 'http://127.0.0.1:4010/opensearch', OPENSEARCH_INDEX_PREFIX: 'mmtest', REDIS_URL: '' } });
const line = out.split('\n').find((l) => l.startsWith('Indexed')) ?? out.slice(-300);
const docs = await sandbox('/opensearch/docs', { index: 'mmtest_products' });
check(/^Indexed \d+ live products; removed \d+/.test(line), 'search re-index script runs to completion', line);
check(!!docs?.[String(silk)] && docs[String(silk)].colors.includes('Emerald') && docs[String(silk)].sizes.includes('M'), 'live product indexed with its sizes and colours');
check(docs && !docs[String(cotton)], 'stale entry for a deactivated product is removed by the re-index');
check(docs && Object.values(docs).every((d) => d.status === 'ACTIVE'), 'index holds live products only', docs ? Object.keys(docs).length : 0);
done();
